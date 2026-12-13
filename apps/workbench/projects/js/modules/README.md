# Linked modules

The entry imports a named binding and exports its answer. The module runner links both files and displays the namespace of the entry.

**Expected result**  `{"total":42}`

## Follow main.js:main

In Files open math.js. Choose math.js:add in IR, then follow the addition to line 2. Compare it with the call in main.js. Modules use Bytecode and Ign.

## Try an edit

Replace the addition in math.js with subtraction. Keep main.js untouched and run again.
