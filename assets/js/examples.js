/* Error Explanation Assistant — example programs.
 * Each language has a working example and an example that fails with one clear error. */
(function (root) {
  'use strict';
  root.EEA_EXAMPLES = {
    python: {
      ok: {
        stdin: 'Sam',
        code: [
          '# Average of test scores',
          'scores = [85, 92, 78]',
          'total = sum(scores)',
          'average = total / len(scores)',
          '',
          'name = input("Enter your name: ")',
          'print()',
          'print(f"Hello, {name}!")',
          'print("Average score:", round(average, 1))',
          '',
          'for score in scores:',
          '    print("*" * (score // 10), score)'
        ].join('\n')
      },
      error: {
        code: [
          '# Shopping list total',
          'prices = [2.5, 4.0, 1.25]',
          'total = 0',
          '',
          'for price in prices:',
          '    total = total + price',
          '',
          'print("Number of items:", len(prices))',
          'print("Total:", totl)'
        ].join('\n')
      }
    },

    javascript: {
      ok: {
        code: [
          '// Shopping cart summary',
          'const prices = [12.5, 8.99, 23];',
          'const total = prices.reduce((sum, p) => sum + p, 0);',
          '',
          'console.log("Items:", prices.length);',
          'console.log("Total: $" + total.toFixed(2));',
          '',
          'const user = { name: "Sam", items: prices.length };',
          'console.log(user);'
        ].join('\n')
      },
      error: {
        code: [
          '// Fruit basket',
          'const items = ["apple", "banana", "cherry"];',
          '',
          'function countItems(list) {',
          '  return list.length;',
          '}',
          '',
          'console.log("Items:", countItems(items));',
          'console.log("First item:", itms[0]);'
        ].join('\n')
      }
    },

    java: {
      ok: {
        stdin: 'Sam',
        code: [
          'import java.util.Scanner;',
          '',
          'public class Main {',
          '    public static void main(String[] args) {',
          '        Scanner sc = new Scanner(System.in);',
          '        System.out.print("Enter your name: ");',
          '        String name = sc.nextLine();',
          '',
          '        int[] marks = {78, 85, 92};',
          '        int sum = 0;',
          '        for (int m : marks) {',
          '            sum += m;',
          '        }',
          '',
          '        System.out.println();',
          '        System.out.println("Hello, " + name + "!");',
          '        System.out.printf("Average: %.1f%n", (double) sum / marks.length);',
          '    }',
          '}'
        ].join('\n')
      },
      error: {
        code: [
          'public class Main {',
          '    public static void main(String[] args) {',
          '        int apples = 12;',
          '        int friends = 4;',
          '        System.out.println("Apples: " + apples)',
          '        System.out.println("Each friend gets: " + apples / friends);',
          '    }',
          '}'
        ].join('\n')
      }
    },

    cpp: {
      ok: {
        code: [
          '#include <iostream>',
          '#include <vector>',
          'using namespace std;',
          '',
          'int main() {',
          '    vector<int> marks = {78, 85, 92};',
          '    int sum = 0;',
          '    for (int m : marks) {',
          '        sum += m;',
          '    }',
          '',
          '    cout << "Count: " << marks.size() << endl;',
          '    cout << "Average: " << (double) sum / marks.size() << endl;',
          '    return 0;',
          '}'
        ].join('\n')
      },
      error: {
        code: [
          '#include <iostream>',
          '',
          'int main() {',
          '    int a = 7, b = 3;',
          '    cout << "Sum: " << a + b << endl;',
          '    cout << "Product: " << a * b << endl;',
          '    return 0;',
          '}'
        ].join('\n')
      }
    },

    html: {
      ok: {
        code: [
          '<!DOCTYPE html>',
          '<html lang="en">',
          '<head>',
          '  <meta charset="UTF-8">',
          '  <meta name="viewport" content="width=device-width, initial-scale=1.0">',
          '  <title>My Profile</title>',
          '  <style>',
          '    body { font-family: Arial, sans-serif; padding: 24px; color: #222; }',
          '    .card { max-width: 320px; padding: 20px; border-radius: 12px; background: #f1f5ff; }',
          '    button { padding: 8px 16px; border: 0; border-radius: 8px; background: #5b5bff; color: white; }',
          '  </style>',
          '</head>',
          '<body>',
          '  <div class="card">',
          '    <h1>Hello World</h1>',
          '    <p>I am learning <strong>HTML</strong> and <em>CSS</em>.</p>',
          '    <button onclick="greet()">Say hi</button>',
          '    <p id="msg"></p>',
          '  </div>',
          '  <script>',
          '    function greet() {',
          '      document.getElementById("msg").textContent = "Hi there!";',
          '      console.log("Button clicked");',
          '    }',
          '  </script>',
          '</body>',
          '</html>'
        ].join('\n')
      },
      error: {
        code: [
          '<!DOCTYPE html>',
          '<html lang="en">',
          '<head>',
          '  <title>My Portfolio</title>',
          '</head>',
          '<body>',
          '  <h1>Welcome to my page</h2>',
          '  <img src="photo.jpg">',
          '  <p>I love <b>coding and <i>design</b></i></p>',
          '  <ul>',
          '    <li>HTML</li>',
          '    <li>CSS</li>',
          '  </ul>',
          '</body>',
          '</html>'
        ].join('\n')
      }
    },

    css: {
      ok: {
        code: [
          'body {',
          '  font-family: Arial, sans-serif;',
          '  background-color: #f4f6fb;',
          '  padding: 24px;',
          '}',
          '',
          'h1 {',
          '  color: #4338ca;',
          '}',
          '',
          '.box {',
          '  padding: 16px;',
          '  border-radius: 10px;',
          '  background: white;',
          '  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.1);',
          '}',
          '',
          '.button {',
          '  display: inline-block;',
          '  margin-top: 12px;',
          '  padding: 8px 16px;',
          '  border-radius: 8px;',
          '  background-color: tomato;',
          '  color: white;',
          '}'
        ].join('\n')
      },
      error: {
        code: [
          'body {',
          '  font-family: Arial, sans-serif;',
          '  backgroud-color: #f4f4f4;',
          '}',
          '',
          'h1 {',
          '  colour: #333;',
          '  font-size: 32 px;',
          '}',
          '',
          '.box {',
          '  width: 300;',
          '  border: 1px solid #ccg;',
          '}'
        ].join('\n')
      }
    }
  };

  /** HTML used to preview CSS. Elements for unknown class/id selectors are added automatically. */
  root.EEA_CSS_TEMPLATE = [
    '<h1>Heading</h1>',
    '<p>This is a paragraph with a <a href="#">link</a>.</p>',
    '<div class="box">',
    '  <h2>A box</h2>',
    '  <p>Some text inside the box.</p>',
    '  <span class="button">Button</span>',
    '</div>',
    '<ul>',
    '  <li>First item</li>',
    '  <li>Second item</li>',
    '</ul>'
  ].join('\n');
})(typeof window !== 'undefined' ? window : globalThis);
