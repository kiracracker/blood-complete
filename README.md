<p align="center"><img src="https://raw.githubusercontent.com/kiracracker/blood-complete/main/icon.png" width="90" alt="Blood Complete"></p>

# Blood Complete 3

**Write, explore and run [Blood](https://blood-lang.org/) in VS Code.** Type part of a function name, see how to call it, then check your program or run it from the editor toolbar.

[Install from the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=kiracracker.blood-complete) · [GitHub](https://github.com/kiracracker/blood-complete) · [Download VSIX](https://github.com/kiracracker/blood-complete/releases/latest) · [Report an issue](https://github.com/kiracracker/blood-complete/issues)

![Blood Complete walkthrough showing a standard library completion, a method call and Go to Definition](https://raw.githubusercontent.com/kiracracker/blood-complete/main/demo.gif)

[Watch the 18-second demo](https://github.com/kiracracker/blood-complete/raw/refs/heads/main/blood-complete-demo.mp4)

## Try it in 30 seconds

1. Open the Command Palette and run **Blood Complete: Open Playground**. The sample opens in an unsaved tab. You can explore it without installing a compiler.
2. Inside `main`, type `player.` and choose `label`. Hover over `label` for an example or press **F12** to visit the definition.
3. Type `write_ou` and accept `write_out`. The extension fills in the full path. Replace the selected argument with `player.label()` and add `?` after the call.

```blood
std.sys.Stdio.write_out(player.label())?
```

## What's new in version 3

### Choose exactly what to run

Install the [Blood compiler](https://github.com/anomalyco/blood), open a trusted project folder and select a saved `.blood` file. The editor toolbar has separate **Run**, **Build** and **Check** buttons. For a quick check while editing, choose the check mark.

| Action | What VS Code starts | Windows and Linux | macOS |
| --- | --- | --- | --- |
| Run | `blood run` to execute the program | Ctrl+Alt+F5 | Cmd+Option+F5 |
| Build | `blood build` to produce a binary | Ctrl+Alt+B | Cmd+Option+B |
| Check | `blood check` to report problems without running the program | Ctrl+Alt+C | Cmd+Option+C |
| Test | `blood test` to run the test suite | Ctrl+Alt+T | Cmd+Option+T |

The nearest `package.blood` or `workspace.blood` sets the working directory. Each action has its own terminal. **Run** also works with a standalone file. The compiler may compile code as part of running it.

- Choose **Run Existing Executable** to launch a trusted binary without compiling or saving edits.
- Choose **Run File** to run one source file without package settings or linked dependencies.
- Choose **Build Release** for an optimized build. Set **Run Arguments** to pass arguments, one per entry.

### See both sides of a C binding

Declare an external service in the current file. Blood Complete reads the declaration, including the native symbol and parameter modes. This example assumes a compatible Color type.

```blood
extern service Graphics {
    fn clear_background(move color: Color) = "ClearBackground"
}
```

Type `Graphics.` to find `clear_background`. Hover over the method to see **ClearBackground**, its parameter and an example call.

```blood
Graphics.clear_background(move color)
```

The example assumes a variable named `color`. Substitute your own value and link the native library in your project. This works from your declarations, without a library-specific catalog.

### Get compiler information while you edit

In a trusted folder, Blood Complete starts `blood lsp` for saved Blood files. Hover combines compiler information with local documentation and call examples. Use **F12** for definitions, **Ctrl+T** or **Cmd+T** for workspace symbols, and **Outline** for the current file. Folding and diagnostics depend on what the server returns.

If the compiler is missing, set **Blood Complete: Compiler Path** to its absolute path in User Settings. Run **Blood Complete: Restart Language Server** to reconnect and open the log. If another extension already starts the server, turn off **Blood Complete > Language Server**.

### Keep writing offline

The bundled Blood 0.0.27 index covers **8,894 symbols**, including **6,103 functions and operations**. Open completion details or hover to read documentation, parameters, return types and a sample call. Where documentation is missing, the extension describes the signature. Generated examples illustrate syntax and may need your variables, imports or services.

### Recognize Blood files at a glance

Compatible themes display the [Blood file icon](https://blood-lang.org/favicon.svg) in tabs and Explorer. With **Material Icon Theme**, run **Blood Complete: Use Official Blood File Icon in Material Icon Theme** once. This changes only the `*.blood` association in your user settings. Remove that entry to opt out.


## Editing

| Action | How to use it |
| --- | --- |
| Complete a path | Type `std.`, `std.sys.Stdio.`, `Vec.` or press Ctrl+Space. |
| Complete by short name | Type at least three letters of a common function such as `read_text` or `write_out`. |
| Follow a chain | Try `player.name.trim().` in the playground. |
| See a signature | Type an opening parenthesis or press Ctrl+Shift+Space. Tab moves between placeholders. |
| See a declaration | Hover over a local or library name. Use F12 for a declaration in the current file. |
| Highlight uses | Place the caret on a supported name to see reads and writes in its scope. |
| Explore a file | Use Outline or Ctrl+Shift+O to jump to types, fields, functions or tests. |
| Explore the library | Run **Blood Complete: Search Standard Library**. Select an entry to insert the full path into your selection. |

## Colors

The default **Vivid** setting adds separate colors for functions, types, services, effects, parameters, fields, namespaces, constants and control flow. It follows light and dark mode, leaves high contrast to the theme, and applies only to Blood editors. The underlying TextMate grammar covers comments, raw and interpolated strings, numeric literals, operators and keywords.

To keep only native theme colors, set **Blood Complete › Highlighting** to **theme**. Other switches control local functions, receiver methods, standard library shortcuts, argument insertion and occurrence highlights.

## Templates

| Prefix | Result | Prefix | Result |
| --- | --- | --- | --- |
| `bmain` | Main with standard output | `bfn` | Typed function |
| `bout` | Standard output | `berr` | Standard error |
| `bread` | Read UTF-8 text | `btrim` | Trim text |
| `bstruct` | Struct | `benum` | Enum |
| `bvec` | Vector | `bpush` | Push a value |
| `bmap` | Map | `bconst` | Typed constant |
| `boption` | Match Option | `bresult` | Match Result |
| `bfor` | Range loop | `bif` | Conditional expression |
| `btest` | Test and assertion | `bjson` | Encode JSON |

## Compatibility

Everything runs locally. The language server does not trigger a Build task. Run executes your program and Test executes your tests. Untrusted folders and untitled files use offline assistance.

The server receives open Blood documents and unsaved edits up to one million UTF-16 units. The local analyzer works in the current file. For explicitly typed vectors and common constructors, it filters out methods that require a different element type. It recognizes common declarations, typed values, constructors, several kinds of chained calls and simple scopes. Complex generics, destructuring, closures, nested interpolations and malformed code can lead to missing or extra suggestions. The index targets Blood 0.0.27. Argument insertion leaves error handling to you. For files larger than 220,000 UTF-16 units, the extension limits completions to nearby code and skips the extra color and navigation pass. Native syntax coloring still applies.

## Build and test

The source archive includes the generated catalog. Node.js 20+ and Python 3 can run the core tests and package the extension without additional dependencies.

```sh
node --test core.test.js adapter.test.js model.test.js tools.test.js server.test.js
python package.py
```

Run `node check-examples.js /path/to/blood` for the snippet and playground checks. The optional `node check-grammar.js` integration test uses `vscode-textmate` and `vscode-oniguruma`. For the optional VS Code integration test, copy host-package.json as package.json to a fresh directory and put host-test.js beside it. Use that directory as the development path and host-test.js as the test entry point with the VSIX installed in a separate profile.

To rebuild the catalog, run `node index-stdlib.js /path/to/blood` with a trusted compiler. This command creates a temporary package and reads public APIs with `blood map --docs` and `blood show`. Retain the matching upstream license when rebuilding.

The catalog, its documentation and the adapted Blood grammar are derived from Blood by Anomaly under the MIT license in BLOOD-LICENSE.txt. This is an independent extension.
