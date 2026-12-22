# How to read this book

A trained neural network is a file of numbers and a list of operations to do with them. An inference compiler reads that file and writes a smaller, faster program that does one thing: answer requests with that one network. NVIDIA's TensorRT is the best-known example. This book builds such a compiler from an empty directory, one working piece at a time, and every piece runs inside this page. This preface says what you will build, how to use the bench beside the text, and which conventions the chapters share.

## P.1 What the book builds

The program is called `minirt`, and its two main commands are these. The first reads a trained network from `digits.onnx` and writes an *engine file*, which holds everything needed to run that network and nothing else. The second loads the engine file and answers a request with it, here about test picture number 7, which shows a handwritten 4.

```text
minirt build digits.onnx -o digits.engine
minirt run   digits.engine --image 7
```

You will have both commands at the end of Chapter 2. They will be correct and slow. The rest of the book keeps them working and makes them faster, and two rules hold throughout. The program runs from end to end after every chapter, so an improvement can always be measured on a real request. And a change must first be shown to give the right answers; only then is it timed.

| part | what it adds, in ordinary words | chapters |
|---|---|---|
| I. A correct engine on the CPU | why such a compiler is worth having, a complete one that runs on an ordinary processor, and the checks that keep it correct | 1–4 |
| II. Fast kernels | a *kernel* is the piece of code that does the arithmetic of one step; this part looks at graphics processors, and then writes a program that writes fast kernels | 5–9 |
| III. Choosing by measurement | several versions of each kernel, timed on the real machine, and the best combination kept | 10–13 |
| IV. The runtime | the *runtime* is the program that answers requests; this part makes it use less memory and serve many requests at once | 14–17 |
| V. Real models | networks the compiler was not designed around | 18–20 |

Chapters 1 to 13 are written. The others are planned, and the text names them where a topic is left for later.

You need to be able to read JavaScript, which the compiler is written in, and to remember school algebra. You do not need to have studied machine learning, compilers or processors. Each term is defined before it is used, and printed in **bold** where it is defined. Python appears only where a measurement or a file came from a Python program.

## P.2 The bench and the sketches

The page has three panes: the contents on the left, the chapter in the middle and the bench on the right. The **bench** is the pane where the book's code runs. On a narrow screen the contents move into the menu under the chapter title, and on a phone the bench opens from the Bench button at the top.

A **sketch** is a small program on the bench that runs one idea from the chapter and draws what happens. Its parameters appear as controls under the drawing. A sketch that goes through steps also has a timeline, with buttons for one step back and forward, a slider, and the arrow keys. **Edit source** opens the code. Change it and press **Run**; **Revert** brings the original back. Edits stay in this browser.

> **Try it.** Open [the request sketch](lab:sketch?id=01-overhead/request&step=5) from Chapter 1. It shows a handwritten 4 and the ten scores the network gives it. Press on the picture to blacken or clear pixels, and watch the largest score move to another digit.

A **playground** is a sketch without a fixed idea. It takes over the whole page, and you decide what happens in it: write a network and watch the compiler take it apart, replace a kernel by your own, draw a digit, or change the source of the compiler and see which checks notice. Each one lists a few things to try. The **Play** button at the top opens a page with all the playgrounds and all the sketches.

Three kinds of box interrupt the text. A **Try it** opens a sketch, says what to change and says what you should see. An **Exercise** asks a question and gives the shape of its answer. From Chapter 14 on the reason is folded away behind *Why?*, so that you can think first. A **Careful** warns of a mistake that is easy to make. A link with a red ▸ opens something on the bench: a sketch, or a card about a source with links to the original.

## P.3 How a chapter is built

Each chapter opens with something the program from the previous chapter cannot do, or does badly. Every idea after that comes in the same order: the problem, a small example, a name for what the example shows, and then the code. *Toward a reusable API* lists the functions that later chapters call, *Key points* repeats the chapter in a few sentences, and *Further reading* names the sources worth opening next.

The figures are drawn by programs from the same code and measurements that the text describes. The code listings are cut from the files that run on the bench. A script recomputes the numbers in the text when the book is built.

## P.4 Conventions

| topic | convention |
|---|---|
| shapes | `[rows, columns]`, with the elements stored row after row |
| numbers in a network | 32-bit floating point, written `f32`, four bytes each |
| time | nanoseconds (ns), microseconds (1 µs = 1,000 ns), milliseconds (1 ms = 1,000 µs) |
| speed of arithmetic | GFLOP/s, 10⁹ floating-point operations per second, which is one per nanosecond |
| speed of memory | GB/s, 10⁹ bytes per second, which is one byte per nanosecond |
| sizes of files and arrays | KB and MB are 1,024 and 1,024² bytes |

The times printed in the text were measured on one machine: one core of an Intel Xeon processor at 2.1 GHz, in a virtual machine in a data centre, with Node 22.24, Python 3.13, PyTorch 2.16 and ONNX Runtime 1.29. From Part IV on, the same virtual machine ran on a faster host; those times are scaled to the speed of the first days, so that all numbers can be compared. Your machine will give other times. Most conclusions rest on ratios of ten or more and will hold on yours; the sketches measure your machine so that you can check.
