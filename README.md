<p align="center"><img src="https://raw.githubusercontent.com/kiracracker/blood-complete/main/icon.png" width="90" alt="Blood Complete"></p>

# Blood Complete 3.3

**Which tests should you run after changing one function? Look right above it.**

Blood Complete brings [Blood](https://blood-lang.org/) into VS Code with offline IntelliSense, call examples and separate **Run**, **Build** and **Check** buttons.

**New in 3.3** · Click **Run related tests** above a function to run the tests that reach it in the same file. Click the caller count to jump to the code that uses it.

**Working with C?** Select a prototype like `void ClearBackground(Color color);` with its `Color` definition and [generate a Blood binding](#turn-selected-c-declarations-into-a-blood-draft). If the linker reports a missing symbol, jump from **Problems** to the matching declaration in an open Blood file.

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

## New in 3.3

### Turn selected C declarations into a Blood draft

Select these declarations in a C header or a plain-text tab. Run **Blood Complete: Generate Bindings from C Selection** and enter `Raylib`.

```c
typedef struct Color { unsigned char r, g, b, a; } Color;
void InitWindow(int width, int height, const char *title);
void ClearBackground(Color color);
```

A new unsaved editor opens beside the original. It contains the record, a commented list of native symbols for your package and these methods.

```blood
extern service Raylib {
    fn init_window(width: i32, height: i32, title: std.ffi.CStr) = "InitWindow"
    fn clear_background(move color: Color) = "ClearBackground"
}
```

Check the generated signatures against the [Blood FFI guide](https://github.com/anomalyco/blood/blob/dev/docs/guide/ffi.md) and your C library before using them. The reader accepts simple prototypes, fixed-width scalar types, plain scalar typedef records and borrowed NUL-terminated `const char *` arguments. It assumes standard C calling conventions and common desktop widths. Include the full record before its first use. Select declarations without preprocessor directives or packing attributes. The draft lists unsupported declarations such as callbacks and variadic functions. Verify nullability, ownership, alignment, symbol permissions and libraries yourself. No header or manifest is modified.

### Find the cause of an FFI error

- Try `Raylib.InitWindow(800, 600, "Demo")` beneath the generated declarations. Press **Ctrl+.** over the method name to use its Blood alias. Then use **Ctrl+.** on the title to make it a static C string. Interpolated strings and escape sequences require review. Set `bloodComplete.ffiChecks` to false to disable these warnings.
- Run **Blood Complete: Find C Symbol** to jump from a C name to its declaration across open Blood files.
- When a supported linker message names a C symbol, **Problems** can point to its declaration in a saved, open Blood file under the command directory. If a dependency references a known Windows API, the terminal suggests import libraries even without a matching declaration. **Find Windows Library** lists 20 functions and opens their Microsoft Learn pages. Select a linker log before launching the command to put matches first. The suggestions never change your link settings.

### Run the tests affected by a function

Open a saved file in a trusted Blood package. Use the links above a function to inspect direct callers or run the tests that reach it through other functions. Each selected test runs once per batch. Test links show the latest inline result and duration until the document changes. Use **Stop** to interrupt a batch. Set `bloodComplete.codeLens` to false to hide these links.

**Peek Call Hierarchy** follows incoming and outgoing calls within the active file. The local analysis recognizes direct calls, resolved methods and extern services. Indirect dispatch, generic calls, other files and unresolved references can be missed. Use the full **Test** command before release. If names overlap, use **Run test file** to avoid ambiguous filters.

**Blood Complete: Lint** calls `blood lint` without applying fixes. Run, Test and Lint use the same quiet terminal. Breakpoint markers are enabled for compatible debugger extensions. Compiler discovery checks PATH, then the Windows per-user Programs/Blood/bin folder when applicable, then ~/.blood/bin. An explicit compiler path takes precedence.

## Navigation and testing in 3.2

| Action | How to try it |
| --- | --- |
| Find references | Press **Shift+F12** on a symbol. The language server can supply workspace results. Offline results use the active file and distinguish local scopes. |
| Rename | Press **F2** on a local variable or parameter. Local rename checks for name collisions. Project-wide rename requires a server that supports it. Only reviewable Blood text edits in the same workspace folder are accepted. |
| Inlay hints | Inspect inferred types and argument labels, including calls to external services. Set `bloodComplete.inlayHints` to `both`, `types`, `parameters` or `off`. The editor's own inlay hints switch also applies. |
| Test Explorer | Open the Testing view in a trusted local workspace. Run a saved test or a file and inspect the result and captured output. Refresh after changing a manifest. |
| Failure details | Run **Blood Complete: Show Failures**. The local output channel records the exit code or signal, elapsed time, directory and last 12 non-empty lines of failed processes. Stopped processes are excluded. |
| Server recovery | The extension reopens current documents after an unexpected server exit. It retries after 1, 2 and 4 seconds, with a limit of three restarts per minute. To disable it, turn off `bloodComplete.autoRestartServer`. |

**Test selection.** Discovery reads saved or open `.blood` files up to 1 MB on disk and looks for named `test "…"` blocks. Running tests requires a package or workspace. For individual tests the compiler must support [Blood's name and file filters](https://github.com/anomalyco/blood/blob/dev/docs/compiler-workflow.md) with `blood test -k NAME ./file.blood`. The filter can match multiple tests. Files with overlapping names, escaped labels or more than 300 tests run as a single suite. Run All executes the discovered selections sequentially. The editor's **Test** command still launches one unfiltered `blood test`. Native Testing view sounds and accessibility settings are controlled by VS Code.

**Scope and accuracy.** Offline rename supports local variable, constant and parameter declarations resolved by the current-file analyzer. Complex patterns, raw identifiers and nested string interpolation can require manual review. Inlay hints use local inference, so complex expressions may have missing or approximate labels. Failure output can contain application data. Review it before sharing.

## Quiet execution and error tracking

- **Run**, **Build**, **Check** and **Test** start the selected process directly. Blood Complete skips VS Code task events and filters terminal bells and escape sequences from both output streams. It leaves your sound and accessibility settings alone. Audio played directly by a program or another extension is outside this filter.
- Read the exit code and elapsed time at the bottom of the terminal. Use **Blood Complete: Show Command History** for a session log of command names, directories, durations and exit codes. Launch errors also appear in **Output → Blood Commands**.
- Open **Problems** with Ctrl+Shift+M and press F8 to jump to the next reported issue. The **Blood CLI** source tracks recognized file and line reports inside the command directory, including warnings and runtime traps. Unlocated messages such as linker errors remain in the terminal. The next compiler command in that directory refreshes the list. Editing a file clears its old command markers. **Clear Compiler Problems** leaves live language server diagnostics intact.
- Use **Blood Complete: Stop**, Ctrl+C in the Blood terminal or close its tab to cancel. If several projects are running, Stop lets you choose one.

The terminal supports basic line input, Backspace, Enter and Ctrl+D for end of input. Input is echoed. Use a regular shell for programs requiring hidden password entry, raw key events, full-screen terminal controls or native TTY behavior. Blood Complete commands are independent of VS Code's task list.

## Editor features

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
node --test core.test.js adapter.test.js model.test.js tools.test.js server.test.js runner.test.js features.test.js workflow.test.js
python package.py
```

Run `node check-examples.js /path/to/blood` for the snippet and playground checks. The optional `node check-grammar.js` integration test uses `vscode-textmate` and `vscode-oniguruma`. For the optional VS Code integration test, copy host-package.json as package.json to a fresh directory and put host-test.js beside it. Use that directory as the development path and host-test.js as the test entry point with the VSIX installed in a separate profile.

To rebuild the catalog, run `node index-stdlib.js /path/to/blood` with a trusted compiler. This command creates a temporary package and reads public APIs with `blood map --docs` and `blood show`. Retain the matching upstream license when rebuilding.

The catalog, its documentation and the adapted Blood grammar are derived from Blood by Anomaly under the MIT license in BLOOD-LICENSE.txt. This is an independent extension.
