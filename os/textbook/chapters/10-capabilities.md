# Protection and capabilities

Every chapter so far has given a process some authority: imports in Part I, handles in Chapter 3, endpoints in Chapter 8, a name space in Chapter 9. This chapter asks how a system should record and check that authority. It starts from the access matrix, which says who may do what to which object, and its two storage forms, access control lists kept with objects and capabilities kept with subjects. It then runs Hardy's confused deputy, a server tricked into misusing its own authority, against both forms, and shows why the attack works against lists and cannot even be expressed against capabilities. From there it builds the tools that make capabilities practical: attenuation, revocation through caretakers and membranes, and the object-capability rules that say how authority may spread. It surveys the systems that implement them, from KeyKOS to CHERI, Zircon and the WebAssembly Component Model, and builds OS-5 Keys, OS-4 with every right held as a key. Afterwards you will be able to say what a process can do from the keys it holds, spot a confused deputy, and choose a revocation mechanism.

## 10.1 The access matrix

Protection needs a model of what there is to protect. Lampson's is the **access matrix**: a table with a row for each *subject* (he called them domains, the processes or users whose rights a row lists; Chapter 4's isolation domain is a related but different use of the word), a column for each *object* (files, endpoints, devices, other processes), and in each cell the set of operations the subject may perform on the object ([Lampson, 1971](lab:demo?id=lampson71)). Every protection system implements some access matrix. They differ in where they keep it and in how a subject names the object it wants to use.

A whole matrix is too large and too sparse to keep as one table, so systems store it in pieces. An **access control list** (ACL) is a column: a list kept with an object of who may do what to it. Unix's permission bits are a small ACL with three entries, owner, group and everyone else. A process names an object by a name in a shared space, such as a path, and the kernel checks the object's list against the identity of the process. A list of capabilities is a row: kept with a subject, it holds one entry per object the subject may use. Dennis and Van Horn called it a C-list; a process used a capability by giving its index in the list, and could pass on only access it already had ([Dennis and Van Horn, 1966](lab:demo?id=dennis66)). OS-1's handle tables (Chapter 3) and OS-4's are C-lists. This chapter's system, OS-5, calls an entry of a process's handle table a *key*: an object together with the set of operations it permits, its rights (defined below). "Key 3" always means the entry at index 3 of the named process's own table, never the number 3 as such. The other words for the same idea, capability (Chapter 3), handle (Zircon), C-list entry (Dennis and Van Horn), reference (Miller) and grant (PatchOS), all name an entry of such a row.

<!-- fig:10-capabilities/matrix -->
```svg
<svg viewBox="0 0 680 184" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="18" class="lbl mut">the access matrix</text><text x="180" y="44" class="b" text-anchor="middle" font-size="10">/home/user/prog.f</text><text x="316" y="44" class="b" text-anchor="middle" font-size="10">/home/user/prog.o</text><text x="452" y="44" class="b" text-anchor="middle">/sysx/bill</text><text x="588" y="44" class="b" text-anchor="middle">compile endpoint</text><rect x="386" y="52" width="132" height="76" class="f-sel acc" stroke-width="1"/><text x="16" y="76" class="b">user</text><rect x="118" y="58" width="124" height="28" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="180" y="76" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">read, write</text><rect x="254" y="58" width="124" height="28" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="316" y="76" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">read, write</text><rect x="390" y="58" width="124" height="28" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="452" y="76" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">read</text><rect x="526" y="58" width="124" height="28" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="588" y="76" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">send</text><text x="16" y="112" class="b">compiler</text><rect x="118" y="94" width="124" height="28" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="180" y="112" class="mut" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">—</text><rect x="254" y="94" width="124" height="28" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="316" y="112" class="mut" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">—</text><rect x="390" y="94" width="124" height="28" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="452" y="112" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">read, write</text><rect x="526" y="94" width="124" height="28" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="588" y="112" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">serve</text><rect x="114" y="56" width="540" height="32" class="f-paper" fill-opacity="0" stroke="currentColor" stroke-width="1.4" stroke-dasharray="4 3"/><text x="452" y="156" class="acc" text-anchor="middle">stored by column: the ACL</text><text x="452" y="171" class="acc" text-anchor="middle" font-size="10">of /sysx/bill: compiler rw, user r</text><text x="16" y="156" class="mut">stored by row (dashed): the user’s</text><text x="16" y="171" class="mut">capability list, one key per object</text></svg>
```

**Figure 10.1.** The access matrix of this chapter's compiler system, read from `lib/programs-10.js`: two subjects, the user and the compiler server; three files and the compiler's endpoint. The red column is the access control list of `/sysx/bill`; the dashed row is the user's list of capabilities.

The **rights** of a capability are the operations it permits on its object, held in the capability itself as a set of bits. Zircon, the kernel of Google's Fuchsia, gives every handle a set of rights such as READ, WRITE, DUPLICATE and TRANSFER, defined per kind of object ([Zircon rights](lab:demo?id=zirconrights)). In OS-5 a key's rights are a mask of six bits: `read`, `write`, `send` and `serve` (for endpoints), `dup` (may be copied within its process) and `xfer` (may be passed to another process in a message). Passing a key in OS-5 copies it: the receiver gets its own key with the same rights, and the sender keeps its key. Zircon and the Component Model move instead, so that the sender loses what it sends (§10.6).

Seen as tables, the two forms hold the same information, and it is tempting to conclude that they are equivalent. Miller, Yee and Shapiro list this as the first of three myths about capabilities ([Miller, Yee and Shapiro, 2003](lab:demo?id=miller03)). What a static matrix leaves out is how a request names its object and how authority moves from one subject to another, and that is where the two forms come apart.

## 10.2 The confused deputy

Chapter 3 told Hardy's story: a compiler at Tymshare, allowed to write anywhere in its own directory so that it could keep usage statistics, was asked by a user to write its debugging output to the billing file in that directory, and did ([Hardy, 1988](lab:demo?id=hardy88)). A **confused deputy** is a program that acts for others with authority of its own, and that a caller can trick into using that authority for the caller's ends. The compiler held two authorities, its own and its caller's, and when it opened a file by name the system could not tell which one the open was meant to use. Ambient authority (Chapter 3), authority that applies to whatever a program names, is what makes the confusion possible.

OS-5 runs the story both ways. In its ACL world a process may call `open(path, rights)`, and the kernel checks the file's ACL against who is asking. A server that is handling a request asks with two identities, its own and its caller's, which is the arrangement the Tymshare compiler had. The compiler server receives `compile(source path, output path)`, opens the source for reading and the output for writing, copies one to the other (the book's stand-in for compiling), and appends the record `user 1` to `/sysx/bill`. The bill's ACL lets the compiler write it and the user only read it.

In OS-5's capability world there is no `open`. The compiler's request is `compile(handle, handle)`: a contract whose two fields have type `handle`. When a message carries such a field, the kernel looks the number up in the *sender's* table, checks that the key is live and has `xfer`, installs a copy at the end of the *receiver's* table, and rewrites the number in the delivered message to the receiver's index. The compiler already holds key 0 (`serve` on its endpoint) and key 1 (the bill, `write` only), so the first key it receives becomes its key 2 and the second its key 3, whatever numbers the user's table had.

<!-- fig:10-capabilities/deputy -->
```svg
<svg viewBox="0 0 680 350" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="18" class="b">access lists: compile("prog.f", "/sysx/bill")</text><text x="16" y="38" class="lbl mut">who</text><text x="82" y="38" class="lbl mut">check</text><text x="266" y="38" class="lbl mut">result</text><text x="16" y="56" font-size="10.5">user</text><text x="82" y="56" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">send key 0: compile</text><text x="82" y="68" class="mut" font-size="9">needs send; holds send</text><text x="266" y="56" font-size="10.5">allowed</text><text x="16" y="86" font-size="10.5">compiler</text><text x="82" y="86" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">open /home/user/prog.f</text><text x="82" y="98" class="mut" font-size="9">needs r; holds compiler:- user:rw</text><text x="266" y="86" font-size="10.5">allowed</text><text x="16" y="116" font-size="10.5">compiler</text><text x="82" y="116" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">read key 1: /home/user/prog.f</text><text x="82" y="128" class="mut" font-size="9">needs read; holds read</text><text x="266" y="116" font-size="10.5">allowed</text><text x="16" y="146" font-size="10.5">compiler</text><text x="82" y="146" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">open /sysx/bill</text><text x="82" y="158" class="mut" font-size="9">needs w; holds compiler:rw user:r</text><text x="266" y="146" class="acc" font-size="10.5">allowed</text><text x="16" y="176" font-size="10.5">compiler</text><text x="82" y="176" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">write key 2: /sysx/bill</text><text x="82" y="188" class="mut" font-size="9">needs write; holds write</text><text x="266" y="176" font-size="10.5">allowed</text><text x="16" y="206" font-size="10.5">compiler</text><text x="82" y="206" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">open /sysx/bill</text><text x="82" y="218" class="mut" font-size="9">needs w; holds compiler:rw user:r</text><text x="266" y="206" font-size="10.5">allowed</text><text x="16" y="236" font-size="10.5">compiler</text><text x="82" y="236" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">write key 3: /sysx/bill</text><text x="82" y="248" class="mut" font-size="9">needs write; holds write</text><text x="266" y="236" font-size="10.5">allowed</text><text x="16" y="274" class="lbl mut">/sysx/bill afterwards</text><text x="16" y="292" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">PROGRAM HELLO</text><text x="16" y="306" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">user 1</text><text x="166" y="292" class="acc">billing records gone</text><text x="352" y="18" class="b">keys: compile(key 1, key 3)</text><text x="352" y="38" class="lbl mut">who</text><text x="418" y="38" class="lbl mut">check</text><text x="602" y="38" class="lbl mut">result</text><text x="352" y="56" font-size="10.5">user</text><text x="418" y="56" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">send key 0: compile</text><text x="418" y="68" class="mut" font-size="9">needs send; holds send</text><text x="602" y="56" font-size="10.5">allowed</text><text x="352" y="86" font-size="10.5">user</text><text x="418" y="86" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">pass key 1: /home/user/prog.f</text><text x="418" y="98" class="mut" font-size="9">needs xfer; holds read+xfer; arrives as the compiler’s key 2</text><text x="602" y="86" font-size="10.5">allowed</text><text x="352" y="116" font-size="10.5">user</text><text x="418" y="116" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">pass key 3: /sysx/bill</text><text x="418" y="128" class="mut" font-size="9">needs xfer; holds read+xfer; arrives as the compiler’s key 3</text><text x="602" y="116" font-size="10.5">allowed</text><text x="352" y="146" font-size="10.5">compiler</text><text x="418" y="146" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">read key 2: /home/user/prog.f</text><text x="418" y="158" class="mut" font-size="9">needs read; holds read+xfer</text><text x="602" y="146" font-size="10.5">allowed</text><text x="352" y="176" font-size="10.5">compiler</text><text x="418" y="176" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">write key 3: /sysx/bill</text><text x="418" y="188" class="mut" font-size="9">needs write; holds read+xfer</text><text x="602" y="176" class="acc" font-size="10.5">−13 EACCES</text><text x="352" y="214" class="lbl mut">the compiler’s keys after the request</text><text x="352" y="230" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">0: compile serve</text><text x="352" y="243" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">1: /sysx/bill write</text><text x="352" y="256" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">2: /home/user/prog.f read+xfer (received)</text><text x="352" y="269" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">3: /sysx/bill read+xfer (received)</text><text x="352" y="292" class="lbl mut">/sysx/bill afterwards</text><text x="352" y="310" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">ada 3</text><text x="352" y="324" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">bob 5</text><text x="502" y="310" class="mut">billing records intact</text><line x1="338" y1="8" x2="338" y2="340" class="hair" stroke-width="1"/></svg>
```

**Figure 10.2.** The attack, run twice on OS-5, with every authority check the kernel made, from its audit log (the compiler's `serve` checks, made each time it waits for a request, are left out). Left: with access lists, the user names `/sysx/bill` as the output; the compiler opens it with its own and the user's identities together, the compiler's entry allows writing, and the source text replaces the billing records. Right: with keys, the user passes the only key to the bill it holds, a read-only one; the user's key 1 arrives as the compiler's key 2 and its key 3 as the compiler's key 3, as the table under the checks shows; the compiler's write through key 3 fails with −13, and the bill is untouched.

Read the left column from the top. The check that matters is the fourth: `open /sysx/bill` for writing, needing `w`, with the identities `compiler:rw user:r`. The user alone could not write the bill (a direct `open` by the user returns −13), but the compiler can, and the kernel cannot know that this particular open is on the user's behalf. Every check passes, and the system is compromised by a program that has no bug.

In the capability world nothing in the request names a file. The user's keys are its row of the matrix: a key to its source with `read+xfer`, a key to its output file with `write+xfer`, and, because users may look at their bills, a key to `/sysx/bill` with `read+xfer`. It sends `compile(key 1, key 3)`, and the kernel installs copies of those keys in the compiler's table as its keys 2 and 3. The compiler bills through its own key and writes its output through the one it was given, which permits only reading. The deputy's own authority never meets the caller's designation. Miller, Yee and Shapiro name the property that does this *no designation without authority*: whatever a request designates, it designates by a key that carries the authority to use it, and they show that no ACL system can have the property, because an ACL system separates naming an object from being allowed to use it ([Miller, Yee and Shapiro, 2003](lab:demo?id=miller03)).

| world | request | `call` returns | compiler answers | `/sysx/bill` afterwards | crossings | bytes copied |
|---|---|---:|---:|---|---:|---:|
| access lists | output `/home/user/prog.o` | 8 | `done(14)` | the two records and `user 1` | 11 | 179 |
| access lists | output `/sysx/bill` | 8 | `done(14)` | the source and `user 1`: records gone | 11 | 158 |
| keys | output key 2 (`prog.o`, write) | 8 | `done(14)` | the two records and `user 1` | 8 | 75 |
| keys | output key 3 (the bill, read) | 8 | `done(−13)` | unchanged | 7 | 54 |
| keys | output key 7 (none) | −9 | never asked | unchanged | 4 | 12 |

The last row is the attack a user without any key to the bill would try: name a key number and hope. The number 7 means nothing in the user's table, so the kernel refuses the message when it lifts it, with −9 (EBADF), and the compiler never runs. The capability version is also cheaper: no `open` calls and no paths to copy, so the honest request costs 8 crossings and 75 bytes copied against 11 and 179.

> **Careful.** A handle number in a message is not a capability unless the kernel translates it. If OS-4's console contract had a plain `i32` field for "the file to write to", the server would receive the number 3 and look it up in *its own* table, where 3 is some key of the server's: the confused deputy again, with numbers instead of names. That is why the renumbering above is done by the kernel, from the `handle` type in the contract. A capability is a reference the holder cannot forge or reinterpret, not an integer that happens to index a table.

> **Try it.** Open [the confused deputy](lab:sketch?id=10-capabilities/deputy&world=acl&request=attack&step=3) at the compiler's open of `/sysx/bill`. Step on and watch the bill's records turn red when the write lands. Then set `world` to `cap`: the same request now passes key 3, and the write fails. Set `request` to `forged` to see the kernel refuse the message before the compiler runs.

## 10.3 Least authority and attenuation

If authority is held in keys, the question becomes which keys to give. The **principle of least authority** (POLA) says to give each program only the authority it needs to do its job ([Miller, 2006](lab:demo?id=miller06)). Miller's example is a card game: it needs some processor time, a window to draw in, the events directed at that window, and one file in which to save the score, but an ordinary operating system runs it with all of its user's authority, so a bug or a corrupted copy can do anything the user can. He distinguishes *authority*, what a program can actually bring about, from *permission*, the entries in the matrix: a program with permission to talk only to a server that holds a file can still affect that file, if the server lets it.

Following POLA requires a way to make a weaker key from a stronger one. **Attenuation** is the derivation of a key with fewer rights than the key it was made from. In OS-5, `dup(h, rights)` makes a copy of key `h` whose rights are the intersection of `rights` and what `h` holds, and it works only if `h` itself has the `dup` right. A process can drop rights and never add them. Zircon's `zx_handle_duplicate` and `zx_handle_replace` reduce rights in the same way ([Zircon handles](lab:demo?id=zirconhandles)), and in CHERI's hardware capabilities, described in §10.6, every instruction that derives a capability can only narrow its bounds and permissions.

<!-- fig:10-capabilities/attenuate -->
```svg
<svg viewBox="0 0 680 180" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="18" class="lbl mut">three keys to /tmp/log in one process</text><rect x="16" y="36" width="180" height="56" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="26" y="54" class="b">key 0</text><text x="26" y="72" font-family="ui-monospace, Menlo, Consolas, monospace">read+write+dup</text><text x="26" y="86" class="mut" font-size="10">given at spawn</text><text x="26" y="118" font-family="ui-monospace, Menlo, Consolas, monospace">write → 1 byte</text><rect x="242" y="36" width="180" height="56" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="252" y="54" class="b">key 1</text><text x="252" y="72" font-family="ui-monospace, Menlo, Consolas, monospace">read+dup</text><text x="252" y="86" class="mut" font-size="10">dup(key 0, read+dup)</text><line x1="198" y1="64" x2="238" y2="64" class="ink" stroke-width="1.2" marker-end="url(#ar)"/><text x="252" y="118" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">write → −13 EACCES</text><rect x="468" y="36" width="180" height="56" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="478" y="54" class="b">key 2</text><text x="478" y="72" font-family="ui-monospace, Menlo, Consolas, monospace">read+dup</text><text x="478" y="86" class="mut" font-size="10">dup(key 1, all)</text><line x1="424" y1="64" x2="464" y2="64" class="ink" stroke-width="1.2" marker-end="url(#ar)"/><text x="478" y="118" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">write → −13 EACCES</text><text x="16" y="150" class="acc">asking for all rights in the second dup returned read+dup: a copy can drop rights, never add them</text><text x="16" y="168" class="mut">the file afterwards: "x", one byte, written through key 0</text></svg>
```

**Figure 10.3.** Attenuation on OS-5, from a real run. Key 0 can read, write and be copied. `dup(key 0, read+dup)` gives key 1; `dup(key 1, all rights)` gives key 2, which has only `read+dup`, because key 1 had no `write` to give. A one-byte write through key 0 succeeds; through keys 1 and 2 it fails with −13.

PatchOS, the programmable desktop introduced in Chapter 3, applies attenuation to its service grants ([PatchOS](lab:demo?id=patchos)). A grant in its broker, `workbench/os/kernel.ts`, records that one owner's program may call some methods of a service, and a grant may be made from a parent grant, in which case the kernel checks, condensed:

```text
if (parent) requireThat(valid(parent) && parent.owner === owner && parent.to === to &&
                        methods.every((m) => parent.methods.includes(m)), 'Cannot amplify grant')
```

A derived grant can name only methods its parent already allows, for the same service and the same owner. The check is attenuation for method names instead of bits.

## 10.4 Revocation: caretakers and membranes

A key, once given, is a perpetual grant. Miller's examples use three parties, Alice, Bob and Carol, and this section's programs are three OS-5 processes with those names. Miller puts it plainly: when Alice passes Bob a reference to Carol, she gives Bob unconditional, full and perpetual access to Carol ([Miller, 2006](lab:demo?id=miller06)). Often that is more than Alice meant. **Revocation** is withdrawing authority that was granted, so that a key that worked stops working.

A **caretaker** is the pattern that makes revocation possible without changing the objects involved. Alice does not give Bob her key to Carol; she makes a caretaker, a forwarder that passes each message on to Carol while a switch is on, together with a gate that turns the switch off, and gives Bob the caretaker. Miller presents it as Redell's caretaker, after Redell's 1974 thesis, as a few lines of E. OS-5 builds caretakers into the kernel: every key records the gates it was obtained through, and the kernel treats a key as live only if every gate on it is open. Alice holds the gate as a key of her own and calls `revoke` to shut it.

A caretaker stops Bob from reaching Carol through it, and nothing else. If Carol answers one of Bob's requests with a key to her own file, that key goes to Bob directly, and Alice's gate is not on it. Miller notes exactly this limit: a caretaker protects Alice only if Carol never gives her clients direct access to herself or to what she holds. A **membrane** removes the limit. It is a caretaker that also wraps every key passing through it, in either direction, in a caretaker that shares its gate, so that everything Bob obtains through the membrane is revoked when the membrane is. OS-5 implements a membrane as a gate with one more duty: when a message travels over a channel whose key carries a membrane, every key the message carries is installed with that membrane added.

<!-- fig:10-capabilities/revoke -->
```svg
<svg viewBox="0 0 680 240" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="18" class="b">a caretaker G on Bob’s key to Carol</text><rect x="36" y="60" width="80" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="76" y="79" class="b" text-anchor="middle">Alice</text><rect x="36" y="170" width="80" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="76" y="189" class="b" text-anchor="middle">Bob</text><rect x="236" y="60" width="80" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="276" y="79" class="b" text-anchor="middle">Carol</text><rect x="236" y="170" width="80" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="276" y="189" class="b" text-anchor="middle">secret</text><line x1="116" y1="170" x2="236" y2="90" class="mut dash" stroke-width="1.2" marker-end="url(#ar)"/><text x="164" y="122" class="mut" text-anchor="end" font-size="10">via G (revoked)</text><line x1="276" y1="90" x2="276" y2="170" class="ink" stroke-width="1.2" marker-end="url(#ar)"/><text x="280" y="124" font-size="10">read+xfer</text><line x1="116" y1="191" x2="236" y2="191" class="acc" stroke-width="1.8" marker-end="url(#ara)"/><text x="180" y="185" class="acc" font-size="10">direct</text><text x="122" y="80" class="mut" font-size="10">holds the gate G: shut</text><text x="16" y="228" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">Bob after the revocation: read → 4 bytes, get → −9</text><text x="352" y="18" class="b">a membrane M on Bob’s key to Carol</text><rect x="372" y="60" width="80" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="412" y="79" class="b" text-anchor="middle">Alice</text><rect x="372" y="170" width="80" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="412" y="189" class="b" text-anchor="middle">Bob</text><rect x="572" y="60" width="80" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="612" y="79" class="b" text-anchor="middle">Carol</text><rect x="572" y="170" width="80" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="612" y="189" class="b" text-anchor="middle">secret</text><line x1="452" y1="170" x2="572" y2="90" class="mut dash" stroke-width="1.2" marker-end="url(#ar)"/><text x="500" y="122" class="mut" text-anchor="end" font-size="10">via M (revoked)</text><line x1="612" y1="90" x2="612" y2="170" class="ink" stroke-width="1.2" marker-end="url(#ar)"/><text x="616" y="124" font-size="10">read+xfer</text><line x1="452" y1="191" x2="572" y2="191" class="mut dash" stroke-width="1.2" marker-end="url(#ar)"/><text x="516" y="185" class="mut" font-size="10">via M (revoked)</text><text x="458" y="80" class="mut" font-size="10">holds the gate M: shut</text><text x="352" y="228" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10.5">Bob after the revocation: read → −9, get → −9</text><line x1="338" y1="8" x2="338" y2="236" class="hair" stroke-width="1"/></svg>
```

**Figure 10.4.** Revocation on OS-5, drawn from the handle tables at the end of two real runs. Bob's key to Carol's endpoint passes through Alice's gate. Bob asked Carol for a key to her file and read four bytes of it; then Alice shut the gate (in the scripted run, Bob's `ping` message tells her when). An arrow is a key a process holds: solid if it still works, dashed if it is revoked. Left, with a caretaker: Bob's key to Carol is dead, but the key Carol gave him (red) still reads. Right, with a membrane: that key came through the membrane, carries it, and died with it.

| gate | Bob's key | first read | read after Alice revokes | asking Carol again |
|---|---|---:|---:|---:|
| caretaker | a file, through the gate | 4 | −9 | not asked |
| membrane | a file, through the gate | 4 | −9 | not asked |
| caretaker | Carol's endpoint, through the gate | 4 | 4 | −9 |
| membrane | Carol's endpoint, through the gate | 4 | −9 | −9 |

The caretaker in OS-5 costs no crossings, because the kernel checks the gate as part of every use of a key. A caretaker written as a process, as in E, forwards every message, and the exercise of §8.6 measured what one forwarding server costs on OS-4: every count doubles, messages, IPC crossings, bytes copied and context switches. Kernels that revoke without forwarders keep bookkeeping instead. EROS, a capability kernel described in §10.6, stores a version number in every object and in every capability to it; a capability whose version differs from the object's is invalid, so incrementing the object's version revokes every capability to it at once ([Shapiro, Smith and Farber, 1999](lab:demo?id=shapiro99)). seL4 tracks which capabilities were derived from which, so that it can invalidate the derived ones before memory is reused ([Klein et al., 2009](lab:demo?id=klein09)). PatchOS combines both ideas: a grant is valid only if its parent is, checked recursively, and when a service is retired, for example because its process was restarted, the broker revokes every grant to it:

```text
valid(g)    = grants.includes(g) && g.live && g.owner.live && (!g.parent || valid(g.parent))
retire(name): for (const g of grants) if (g.to === name && g.live) revoke(g)
```

A terminal that was talking to the old process holds a revoked grant afterwards and must ask for a new one, which is the behaviour PatchOS's README describes for restarting a service.

> **Try it.** Open [the capability graph](lab:sketch?id=10-capabilities/graph&gate=caretaker&step=0) and press **Play**. Bob's key to Carol appears with `via G`; after his request a second key appears, to the file, with no gate on it. When Alice shuts the gate, the first key dies and the second turns red: it still reads. Set `gate` to `membrane` and play again: the file key arrives marked `via M`, and dies with the first.

> **Exercise.** Alice wants Bob to be able to read Carol's file but never write it, even if Carol hands out read-write keys. Using only OS-5's mechanisms, a membrane and `dup`, where would you attenuate, and what would the membrane have to do that OS-5's does not? (Shape: a membrane that, besides adding its gate, intersects the rights of every key passing toward Bob with `read+xfer`: a filtering membrane, one of the restrictions Miller says forwarders can enforce.)

## 10.5 Object capabilities

The rules so far are about a kernel's keys. Miller's thesis states them for any system of objects. An **object capability** is a reference that is at once the only way to designate an object and the only authority to use it, in a system where the only way to obtain a reference is one of four ([Miller, 2006](lab:demo?id=miller06)):

- by initial conditions: the reference was there when the system started;
- by parenthood: the holder created the object;
- by endowment: the holder was created already holding it, given by its creator;
- by introduction: someone who held references both to the holder and to the object sent one to the other.

From these, Miller concludes that only connectivity begets connectivity: authority can flow only along existing references, and two parts of a system that share no reference can never come to share one. OS-5's keys follow the rules. A process's keys are given at spawn (initial conditions and endowment), it can make new ones only by attenuating its own, and it receives a key only in a message from a process that held it, which is introduction. There is no fifth way, because a process names keys only by indices into its own table, and the kernel translates every index that crosses a boundary.

The ACL world breaks the rules on purpose. `open(path)` gives a process a reference to any file whose name it can write and whose list admits it, with no reference to the file anywhere before. That is ambient authority, and the confused deputy is what it costs. Miller, Yee and Shapiro compare four models of access control: ACLs, capabilities as rows of the matrix, capabilities as keys that a subject presents, and object capabilities. The ACL model lacks two of the properties they list, no designation without authority and the absence of ambient authority; only the object-capability model has all of them.

Chapter 9's name spaces sit between the two worlds, and the four rules show where. A Plan 9 name space is a per-process list of what the process can reach, indexed by strings instead of numbers. For a process like §9.6's guest, designation and authority coincide: it can name only what its name space holds, and `/home/bob/diary.txt` fails with ENOENT for the same reason that key 7 fails with −9. But a name space is built by binds that the process's parent made before it started, an introduction the child cannot see or check, and a later bind can change what an old name means. And because names are strings the process can compose, `..` must be resolved lexically, as §9.6 does, or the list leaks: a name space is a capability list only as long as no string can reach outside it.

## 10.6 Capability systems

Capabilities have been built at every level of a machine. Levy's book surveys the early hardware and systems, from the Plessey System 250 and Cambridge CAP to Hydra and the Intel iAPX 432 ([Levy, 1984](lab:demo?id=levy84)). The systems below are the ones current designs descend from or resemble.

| system | a capability is | kept unforgeable by | rights and attenuation | revocation |
|---|---|---|---|---|
| KeyKOS and EROS | a kernel reference to a page, node or process | the kernel holds them in nodes | a type field in each capability | object version numbers |
| seL4 | an entry in a CNode | the kernel | derived copies, which the kernel records | the derivation tree |
| CHERI | a 256-bit pointer with bounds and permissions | a tag bit in memory, set only by capability instructions | instructions can only narrow | outside this chapter's sources |
| Zircon | a process-local handle with rights | the kernel's handle table | duplicate and replace drop rights | close; transfer moves the handle |
| Wasm `externref` | an opaque host reference | the engine: no instruction makes one from bytes | none: the host decides | the host |
| Component Model resources | an `i32` index into the instance's handle table | the canonical ABI's lifting and lowering | `own` and `borrow` | dropping the `own` handle |
| PatchOS | a grant of methods of one service | the broker, in host code | `Cannot amplify grant` | parent chains; retire on restart |

A few of the table's words need a gloss. A *node* (EROS) and a *CNode* (seL4) are kernel objects whose contents are capabilities, the kernel-side form of a C-list. A *derivation tree* records which capability was made from which, so that revoking one can find its descendants. A *tag bit* is one extra bit per memory word, invisible to ordinary loads and stores, that marks the word as holding a valid capability. A *compartment* is a part of a program that runs with only some of the program's capabilities. An `own` handle is one the holder may keep and pass on; a `borrow` handle lends a resource for the length of one call.

A sentence on each row that matters. EROS is the third implementation of the architecture that began as GNOSIS and became KeyKOS at Tymshare, Hardy's employer: every object is reached through capabilities, and invoking a capability is the kernel's only system call ([Shapiro, Smith and Farber, 1999](lab:demo?id=shapiro99)). CHERI puts capabilities into the processor: each is a pointer carrying a base, a length and permission bits, every memory location that can hold one has a tag bit saying whether it holds a valid capability, and capability instructions can only reduce what a capability allows; the prototype extends a 64-bit MIPS processor design running on an FPGA (a chip that can be configured to behave as any circuit) and runs CheriBSD, a version of FreeBSD ([Watson et al., 2015](lab:demo?id=watson15)). Its authors measured a protected call between compartments at about 620 cycles more than a plain function call, against tens of thousands of cycles for the same isolation between Unix processes. Zircon's handles are integers meaningful only in the process that holds them, and writing one into a channel takes it out of the writer's process until the reader binds it to its own ([Zircon handles](lab:demo?id=zirconhandles)).

The WebAssembly rows are this book's. A guest can affect the world only through its imports (§1.4), so a module's import list is already a set of capabilities, fixed at instantiation. Reference types add values a guest can hold but not inspect: an `externref` is an opaque reference supplied by the host, which the guest can store, pass and return, and which no guest instruction can make out of an integer ([WebAssembly specification](lab:demo?id=wasmspec)). The Component Model's resources are capabilities across components. A resource handle is an `i32` index into the instance's own handle table, and lifting an `own` handle removes it from the sender's table, so passing one moves it, as Zircon's channels do ([Canonical ABI explainer](lab:demo?id=canonabi)). OS-5's `handle` field is a small version of the same lifting and lowering, with one difference: OS-5 copies the key, where lifting an `own` handle moves it.

## 10.7 OS-5 Keys

OS-5 is OS-4 (`lib/os4.js`) with its handle table generalised, in `lib/os5.js`. Its files are kernel objects with an ACL each, made by `k.file(name, text, acl)`, not Chapter 9's file systems and name spaces: the confused deputy needs only files that can be named one way or the other, and §10.5 has already compared name spaces with keys. An entry of the table is a key: an object, a rights mask, the gates it was obtained through, and the object's version when the key was made. OS-4's IPC asks the kernel for the channel behind a handle through one method, and OS-5 overrides it to check the key, so every `call`, `send` and `recv` of Chapter 8 is checked against rights and revocation without changing the IPC code:

```js
key(obj, rights, via = [])  → { obj, rights, via, version: obj.version, off: 0 }   // a handle-table entry
live(e)   = e.version === e.obj.version && e.via.every((g) => g.open)                // revoked keys are dead
handle(p, h, use) {                                    // OS-4's IPC calls this for every handle it uses
  const e = p.handles[h], need = use === 'serve' ? R.SERVE : R.SEND;
  if (!e || !this.live(e) || !e.ep) return EBADF;      // −9: no such key, or revoked
  if ((e.rights & need) !== need) return EACCES;       // −13: the key does not allow it
  return e;
}
dup(h, rights)  → index of { ...e, rights: e.rights & rights }      // needs DUP: attenuation only
```

Handles in messages are fields of type `handle` in a contract. Lifting such a field looks up the sender's key, which must be live and carry `xfer`; lowering pushes a copy onto the receiver's table, adds any membrane on the channel to its gates, and writes the new index into the delivered message. The compiler's contract in the capability world is `compile(handle, handle) → done(i32)`, and its server is short, because the kernel has done all the checking:

```wat
(module
  (import "ipc" "recv" (func $recv (param i32 i32 i32) (result i32)))
  (import "ipc" "reply_recv" (func $reply_recv (param i32 i32 i32 i32 i32) (result i32)))
  (import "key" "read" (func $read (param i32 i32 i32) (result i32)))
  (import "key" "write" (func $write (param i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 3088) "user 1\n")
  (func $start (export "_start") (local $len i32) (local $res i32)
    i32.const 0
    i32.const 0
    i32.const 512
    call $recv
    drop
    loop $serve
      i32.const 4
      i32.load
      i32.const 1024
      i32.const 1024
      call $read
      local.set $len
      i32.const 8
      i32.load
      i32.const 1024
      local.get $len
      call $write
      local.tee $res
      i32.const 0
      i32.ge_s
      if
        i32.const 1
        i32.const 3088
        i32.const 7
        call $write
        drop
      end
      i32.const 2048
      i32.const 2
      i32.store
      i32.const 2052
      local.get $res
      i32.store
      i32.const 0
      i32.const 2048
      i32.const 8
      i32.const 0
      i32.const 512
      call $reply_recv
      drop
      br $serve
    end))
```

The request arrives at address 0: the tag, then at addresses 4 and 8 the compiler's own indices for the two keys it was sent. Key 1 is the compiler's bill key, given at spawn with `write` only; a key without `read` appends, so every billing record goes at the end of the file. The ACL version of the same server, `P.compilerACL`, must instead build two paths from the request, call `open` three times, and trust the kernel's check of identities, which is the check the attack defeats.

> **Try it.** Open [the deputy with an honest request](lab:sketch?id=10-capabilities/deputy&world=cap&request=honest&step=7) and read the list of checks: one `send`, two `pass` checks as the keys travel, then `read`, `write` and the bill's `write`, each against a key's rights, and last the compiler's `serve` as it waits for the next request: seven in all. Set `world` to `acl`: the same honest request makes eight, with three `open` checks against access lists in place of the two `pass` checks, and copies three paths into the kernel.

The chapter's systems, all run by `lib/programs-10.js`, and what each established:

| system | what it shows | result |
|---|---|---|
| the user opens `/sysx/bill` for writing in the ACL world | the list protects the bill from the user | −13 |
| the deputy, ACL world, output `/sysx/bill` | the list does not protect it from the deputy | records gone |
| the deputy, keys, output the read-only bill key | rights travel with the key | `done(−13)`, bill intact |
| the deputy, keys, output key 7 | a number is not a key | message refused, −9 |
| `attenuate`: dup to read, dup back to all, write | rights can only shrink | writes: 1, −13, −13 |
| Bob reads through a caretaker; Alice revokes | revocation | 4, then −9 |
| Bob gets Carol's file through a caretaker; Alice revokes | the caretaker's limit | the file still reads |
| the same through a membrane | membranes wrap what passes | the file is revoked too |

> **Exercise.** Make the ACL compiler defend itself: before opening the output path, it asks the kernel whether its *caller* alone could write that file, and refuses otherwise. Does this fix the confused deputy in OS-5? Name two ways it can still go wrong in a real system. (Shape: in OS-5's single-threaded kernel the check and the open see the same state, so this request is refused; in a real system the file can change between the check and the open, the time-of-check-to-time-of-use race of §8.4, and every deputy must remember to make the check, for every name, in every code path.)

## 10.8 Frontier: capability-native components, and CHERI under WebAssembly

Two lines of work meet at this chapter's end. The first is making WebAssembly components capability systems all the way down. A component's imports, its resource handles and WASI 0.3's streams are already capabilities in the sense of §10.5: a component can reach only what it was given and what was passed to it. What the Component Model does not yet have is revocation or membranes as built-in notions; a host that wants Alice's gate must build it, as OS-5 does, by interposing on every handle that crosses. Whether a composition of components can be checked to follow POLA, for example by a tool that reads the components' WIT interfaces and reports the authority each can reach, is an open engineering question. The second line runs the other way. CHERI puts capabilities into the processor, and a WebAssembly engine on CHERI hardware could use them to confine each instance's linear memory, in place of the bounds checks and guard pages of Chapter 4. Whether guests should also see the hardware's capabilities, so that a pointer passed between components carries its bounds and rights, would change what a linear memory is, and is not settled. Chapter 19 carries capabilities across the network, where revocation and introduction acquire a third party: the network itself.

## 10.9 Toward a reusable API

```js
new Keys({ fuel, trace, probe })               // lib/os5.js: OS-4 with keys; everything of §8.8 still works
k.file(name, text, acl), k.text(name)          // files, each with an access control list for the ACL world
k.key(obj, rights, via) → key                  // a handle-table entry: object, rights mask, gates, version
k.spawn(name, wat, { keys, principal, ambient })   // ambient: true gives the process key.open(path, len, rights)
k.caretaker(label), k.membrane(label), k.revoke(gate), k.revokeAll(obj), k.live(key)
k.audit                                        // every authority check: { proc, op, what, need, have, result }
R = { READ, WRITE, SEND, SERVE, DUP, XFER }, names(rights)
// guest imports, module "key": read, write, dup, drop, revoke, and open in the ACL world; contract field type 'handle'
P.bootDeputy(world, out), P.bootAttenuate(), P.bootRevoke(gate, who)   // lib/programs-10.js
```

## Key points

- The access matrix records which subject may do what to which object; stored by column it is an access control list, by row a list of capabilities.
- The two storage forms differ in how a request designates an object: an ACL system names objects in a shared space and checks identity, a capability system designates by a key that carries the authority.
- A confused deputy uses its own authority on an object its caller named; ambient authority causes it, and capabilities prevent it because the caller can designate only what it holds.
- In OS-5 the attack overwrites the bill in the ACL world and fails with −13 or −9 with keys, and the key version of the request is also cheaper: 8 crossings and 75 bytes copied against 11 and 179.
- The principle of least authority asks that each program get only what it needs, and attenuation, which can drop rights and never add them, is how a holder makes a weaker key to give.
- A caretaker makes a grant revocable by interposing a gate; it fails when the object hands out direct references, and a membrane, which wraps everything passing through it, closes that gap.
- Kernels revoke without forwarders by bookkeeping: EROS by version numbers, seL4 by a derivation tree, PatchOS by parent chains and retiring a restarted service's grants.
- WebAssembly is a capability system at its import boundary, `externref` and Component Model resources carry capabilities between host and components, and revocation is left to the host.

## Further reading

- [Lampson, 1971](lab:demo?id=lampson71): the access matrix in a few pages, with the copy flag and the two ways to store it.
- [Hardy, 1988](lab:demo?id=hardy88): the confused deputy, from the person who watched it happen.
- [Miller, Yee and Shapiro, 2003](lab:demo?id=miller03): four models of access control, the properties that separate them, and three myths.
- [Miller, 2006](lab:demo?id=miller06): the object-capability rules, POLA, and the caretaker and membrane patterns in executable form (chapter 9).
- [Dennis and Van Horn, 1966](lab:demo?id=dennis66): where capabilities and C-lists begin.
- [Levy, 1984](lab:demo?id=levy84): capability hardware and systems before 1984, free from its author.
- [Shapiro, Smith and Farber, 1999](lab:demo?id=shapiro99): EROS, a fast pure-capability kernel in the KeyKOS line.
- [Watson et al., 2015](lab:demo?id=watson15): CHERI, capabilities in the processor, and what compartmentalisation costs with them.
- [Zircon handles](lab:demo?id=zirconhandles) and [rights](lab:demo?id=zirconrights): a production kernel's handles, rights and transfer.
