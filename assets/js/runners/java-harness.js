/* Java helper classes, compiled once inside the browser JVM (CheerpJ) and cached.
 *
 * eeaguard.G   Time-limit guard. The runner inserts `eeaguard.G.t();` into every loop body of
 *              the user's program (on the same line, so line numbers do not change). CheerpJ runs
 *              Java on the browser's main thread, so this is what stops an infinite loop.
 * EEACompile   Runs javac and writes its exit code and diagnostics to a file.
 * EEARun       Runs the user's main class in a fresh class loader with redirected stdout/stderr,
 *              stdin from a file, System.exit blocked, the time limit armed and output capped. */
(function (root) {
  'use strict';
  root.EEA_JAVA_HARNESS = {
    version: 4,
    'G.java': [
      'package eeaguard;',
      'public final class G {',
      '  public static volatile long deadline = Long.MAX_VALUE;',
      '  private static int n;',
      '  public static void t() {',
      '    if ((++n & 1023) == 0 && System.currentTimeMillis() > deadline) throw new TimeLimit();',
      '  }',
      '  public static final class TimeLimit extends Error {',
      '    public TimeLimit() { super("time limit exceeded"); }',
      '  }',
      '}'
    ].join('\n'),
    'EEACompile.java': [
      'import java.io.*;',
      'public class EEACompile {',
      '  public static void main(String[] a) throws Exception {',
      '    String outDir = a[0], diagFile = a[1];',
      '    new File(outDir).mkdirs();',
      '    String[] files = new String[a.length - 2];',
      '    System.arraycopy(a, 2, files, 0, files.length);',
      '    String[] args = new String[files.length + 6];',
      '    args[0] = "-d"; args[1] = outDir; args[2] = "-encoding"; args[3] = "UTF-8"; args[4] = "-Xmaxerrs"; args[5] = "20";',
      '    System.arraycopy(files, 0, args, 6, files.length);',
      '    StringWriter sw = new StringWriter();',
      '    PrintWriter pw = new PrintWriter(sw);',
      '    int rc = com.sun.tools.javac.Main.compile(args, pw);',
      '    pw.flush();',
      '    Writer w = new OutputStreamWriter(new FileOutputStream(diagFile), "UTF-8");',
      '    w.write(rc + "\\n" + sw.toString());',
      '    w.close();',
      '  }',
      '}'
    ].join('\n'),
    'EEARun.java': [
      'import java.io.*;',
      'import java.lang.reflect.*;',
      'import java.net.*;',
      'import java.security.Permission;',
      'public class EEARun {',
      '  static class ExitTrap extends SecurityException { final int code; ExitTrap(int c) { super("exit"); code = c; } }',
      '  static class Capped extends OutputStream {',
      '    final OutputStream out; int left; boolean cut;',
      '    Capped(OutputStream o, int max) { out = o; left = max; }',
      '    public synchronized void write(int b) throws IOException { if (left > 0) { out.write(b); left--; } else cut = true; }',
      '    public synchronized void write(byte[] b, int off, int len) throws IOException {',
      '      int n = Math.min(len, left); if (n > 0) { out.write(b, off, n); left -= n; } if (n < len) cut = true; }',
      '    public void flush() throws IOException { out.flush(); }',
      '  }',
      '  public static void main(String[] a) throws Exception {',
      '    String classDir = a[0], mainClass = a[1], stdinFile = a[2], resDir = a[3];',
      '    long limit = Long.parseLong(a[4]);',
      '    Capped co = new Capped(new FileOutputStream(resDir + "/out.txt"), 65536);',
      '    Capped ce = new Capped(new FileOutputStream(resDir + "/err.txt"), 65536);',
      '    PrintStream origOut = System.out, origErr = System.err;',
      '    PrintStream po = new PrintStream(co, true, "UTF-8"), pe = new PrintStream(ce, true, "UTF-8");',
      '    System.setOut(po); System.setErr(pe);',
      '    System.setIn(new BufferedInputStream(new FileInputStream(stdinFile)));',
      '    int code = 0; String status = "ok";',
      '    URLClassLoader cl = new URLClassLoader(new URL[] { new File(classDir).toURI().toURL() }, EEARun.class.getClassLoader());',
      '    System.setSecurityManager(new SecurityManager() {',
      '      public void checkExit(int s) { throw new ExitTrap(s); }',
      '      public void checkPermission(Permission p) { }',
      '      public void checkPermission(Permission p, Object ctx) { }',
      '    });',
      '    try {',
      '      Class<?> c = Class.forName(mainClass, true, cl);',
      '      Method m = c.getMethod("main", String[].class);',
      '      if (!Modifier.isStatic(m.getModifiers())) status = "nostatic";',
      '      else {',
      '        m.setAccessible(true);',
      '        eeaguard.G.deadline = System.currentTimeMillis() + limit;',
      '        m.invoke(null, (Object) new String[0]);',
      '      }',
      '    } catch (InvocationTargetException e) {',
      '      Throwable x = e.getCause();',
      '      if (x instanceof ExitTrap) code = ((ExitTrap) x).code;',
      '      else if (x instanceof eeaguard.G.TimeLimit) status = "timeout";',
      '      else { code = 1; status = "exception"; pe.print("Exception in thread \\"main\\" "); x.printStackTrace(pe); }',
      '    } catch (NoSuchMethodException e) { status = "nomain";',
      '    } catch (ClassNotFoundException e) { status = "noclass";',
      '    } catch (Throwable x) { code = 1; status = "exception"; x.printStackTrace(pe); }',
      '    eeaguard.G.deadline = Long.MAX_VALUE;',
      '    System.setSecurityManager(null);',
      '    po.flush(); pe.flush();',
      '    System.setOut(origOut); System.setErr(origErr);',
      '    Writer w = new OutputStreamWriter(new FileOutputStream(resDir + "/status.txt"), "UTF-8");',
      '    w.write(status + "\\n" + code + "\\n" + (co.cut || ce.cut));',
      '    w.close();',
      '  }',
      '}'
    ].join('\n')
  };

  /**
   * Insert `eeaguard.G.t();` at the start of every loop body without adding new lines.
   * Uses the analyzer's masking helper so strings/comments are never touched.
   */
  root.EEA_JAVA_INSTRUMENT = function (src) {
    const E = root.EEA;
    const masked = E.mask(src, { lineComment: ['//'], blockComment: [['/*', '*/']], strings: ['"', "'"] }).masked;
    const inserts = [];   // { at, text }
    const re = /\b(for|while|do)\b/g;
    let m;
    while ((m = re.exec(masked))) {
      const kw = m[1];
      let k = m.index + kw.length;
      if (kw === 'do') {
        while (/\s/.test(masked[k] || '')) k++;
        if (masked[k] === '{') inserts.push({ at: k + 1, text: 'eeaguard.G.t();' });
        continue;
      }
      while (/\s/.test(masked[k] || '')) k++;
      if (masked[k] !== '(') continue;
      const close = E.matchClose(masked, k);
      if (close < 0) continue;
      let j = close + 1;
      while (/\s/.test(masked[j] || '')) j++;
      if (masked[j] === '{') { inserts.push({ at: j + 1, text: 'eeaguard.G.t();' }); continue; }
      if (masked[j] === ';') {
        // `while (x);` — but not the `while (...)` that ends a do/while loop.
        let p = m.index - 1;
        while (p >= 0 && /\s/.test(masked[p])) p--;
        if (kw === 'while' && masked[p] === '}') continue;
        inserts.push({ at: j, end: j + 1, text: '{eeaguard.G.t();}' });
        continue;
      }
      // Single-statement body: wrap it in braces (find the end of the statement).
      let d = 0, e = j;
      for (; e < masked.length; e++) {
        const ch = masked[e];
        if (ch === '(' || ch === '[' || ch === '{') d++;
        else if (ch === ')' || ch === ']' || ch === '}') { if (d === 0) break; d--; if (d === 0 && ch === '}') { e++; break; } }
        else if (ch === ';' && d === 0) { e++; break; }
      }
      inserts.push({ at: j, text: '{eeaguard.G.t();' });
      inserts.push({ at: e, text: '}' });
    }
    inserts.sort((a, b) => b.at - a.at);
    let out = src;
    inserts.forEach((ins) => { out = out.slice(0, ins.at) + ins.text + out.slice(ins.end || ins.at); });
    return out;
  };
})(typeof window !== 'undefined' ? window : globalThis);
