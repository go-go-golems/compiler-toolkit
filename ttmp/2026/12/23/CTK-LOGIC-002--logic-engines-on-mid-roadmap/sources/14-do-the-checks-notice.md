# Do the coordinator's checks notice a mistake?

scripts/15-do-the-checks-notice.py, with apps/prolog at d7435f6 and apps/datalog at 845da9e, on the laptop. The first trial, with the scripts as they were:

```text
07    without a mistake: right, 43 s. 66 goals, 7 long runs, 5 with a collection at every call: 0 differences
10    without a mistake: right, 23 s. 0 differences
12    without a mistake: right, 35 s. seed 5: 7 rounds on wasm, 420 questions (compare 28, sort 28, msort 28, keysort 28, copy 28, variables 28, univ 
11    without a mistake: right, 27 s. seed 5: {"databases":5,"batches":241,"repair":286,"gave up":371,"rebuild":0,"insert":179,"initial":0,"none":670,
11js  without a mistake: right, 26 s. seed 5: {"databases":47,"batches":2788,"repair":5489,"gave up":2989,"rebuild":0,"insert":2566,"initial":0,"none"
13    without a mistake: right, 27 s. seed 5: {"databases":9,"batches":699,"compared":16776,"failed":27,"wrong":0,"modes":{"database insert":1630,"rep
07    collector: the environments of choice points are not marked                noticed, 71 s. DIFFERS wasm stress: catch((catch(q(X), _, Z = inner),
07    collector: the arguments in choice points are not marked                   noticed, 70 s. DIFFERS wasm stress: catch(throw(f(1, Z, Z)), f(A, B, 
07    collector: a dropped entry does not reset its variable                     NOT NOTICED, 72 s. 66 goals, 7 long runs, 5 with a collection at ever
07    collector: HB stays                                                        NOT NOTICED, 69 s. 66 goals, 7 long runs, 5 with a collection at ever
07    catch: the newest one counts, even if it has been left                     noticed, 30 s. DIFFERS wasm true: catch(throw(a), X, true)
07    catch: its choice point goes although the goal has other answers           noticed, 64 s. DIFFERS wasm true: catch(q(X), _, true)
07    catch: the term stays thrown                                               NOT PLANTED, 0 s. found once in []
07    copy: a term that stands twice in it is copied twice                       NOT NOTICED, 65 s. 66 goals, 7 long runs, 5 with a collection at ever
07    arithmetic: a sum that needs more than 32 bits                             NOT PLANTED, 0 s. found once in []
10    findall: an error that is caught inside takes the answers                  noticed, 33 s. got  [3]
10    findall: after an error, the one around counts                             noticed, 32 s. got  uncaught error: error
10    findall: the end of the answers is not noted                               noticed, 31 s. got  [3]
12    order: names before the number of arguments                                noticed, 32 s. round 0 on wasm: verify-ssa: $compare: 2 problems
12    order: a list is smaller than every structure                              noticed, 39 s. got    'is'([['a','-'(_0)],'g'('it\'s'),['ab'(561,''),
12    sort: elements with equal keys change places                               noticed, 37 s. got    'is'(['k'(0,'x',[1]),'k'(0,'z',[1,2]),'k'(1,'y'
12    sort: equal elements stay                                                  noticed, 36 s. got    'is'(['k'(0,'z',[5,5]),'k'(2,'x',[3,5]),'k'(2,'
12    variables keep their marks                                                 NOT PLANTED, 0 s. found once in []
12    names: a new text is in no bucket                                          NOT NOTICED, 40 s. seed 5: 4 rounds on wasm, 240 questions (compare 1
12    names: a new functor is not in the chain of its name                       NOT NOTICED, 38 s. seed 5: 4 rounds on wasm, 240 questions (compare 1
12    univ: the arguments come in the other order                                noticed, 34 s. got    'is'(['f','a'(-173,_0,'é'),_1])
11    a dead row is not missing                                                  noticed, 21 s. mutual, 51 nodes, batch 0: path is wrong
11    a row may stand on one of the same height                                  noticed, 27 s. double, 52 nodes, batch 3: path is wrong
11    a lost match: negated goals in front of the pivot are only tested before   NOT NOTICED, 28 s. seed 5: {"databases":3,"batches":120,"repair":169,
11    a better value is not a lost row                                           NOT NOTICED, 27 s. seed 5: {"databases":2,"batches":108,"repair":155,
11    settle: rows that came back are lost                                       noticed, 16 s. mutual, 51 nodes, batch 2: apart is wrong
11    settle: the best value is not compared                                     NOT PLANTED, 0 s. found once in []
11    ranks are not copied                                                       NOT NOTICED, 26 s. seed 5: {"databases":3,"batches":121,"repair":171,
11js  a row may stand on a row of the same height                                noticed, 3 s. mutual, 51 nodes, batch 5: path is wrong
11js  new rows get the height of the round before                                NOT PLANTED, 0 s. found once in []
11js  goals behind the pivot do not see removed rows                             NOT NOTICED, 26 s. seed 5: {"databases":40,"batches":2368,"repair":46
13    a lost match adds its value                                                noticed, 4 s. database, 12 nodes, batch 4: both is 6,6, and should be
13    the numbers of matches stay when a later group fails                       noticed, 4 s. database, 12 nodes, batch 40: weight is 5,2,0,-3,7,2,4,
13    after giving up, the lost matches are taken away from an empty table       noticed, 5 s. database, 12 nodes, batch 73: both is 1,-8,0,-3, and sh
13    memory: a changed sum begins with 0                                        noticed, 6 s. repairs, 12 nodes, batch 2 (only new facts): all is 5, 
13    memory: a key without a match keeps its row                                noticed, 6 s. plain, 12 nodes, batch 4: weight is 6,1,3,0,1,-1,11,0,7
13    memory: a sum of 0 is no row                                               noticed, 5 s. plain, 12 nodes, batch 0 (only new facts): weight is , 
13    memory: numbers are not copied                                             noticed, 4 s. plain, 12 nodes, batch 41: weight is 5,2,0,-3,1,0,4,0,7
```

After the changes to the scripts 11, 12 and 13, and with mistakes that are planted properly:

```text
11    without a mistake: right, 46 s. seed 5: {"databases":9,"batches":480,"repair":1387,"gave up":1026,"rebuild":0,"insert":566,"initial":0,"none":14
11js  without a mistake: right, 26 s. seed 5: {"databases":76,"batches":4511,"repair":12992,"gave up":10723,"rebuild":0,"insert":5939,"initial":0,"non
12    without a mistake: right, 35 s. seed 5: 5 rounds on wasm, 300 questions (compare 20, sort 20, msort 20, keysort 15, copy 15, variables 15, univ 
11    a dead row is not missing                                                  noticed, 3 s. mutual, 10 nodes, batch 8: apart is wrong
11    a row may stand on one of the same height                                  noticed, 6 s. mutual, 59 nodes, batch 2: path is wrong
11    a lost match: negated goals in front of the pivot are only tested before   NOT NOTICED, 27 s. seed 5: {"databases":6,"batches":308,"repair":937,
11    a better value is not a lost row                                           noticed, 7 s. mutual, 59 nodes, batch 1: near is wrong
11    settle: rows that came back are lost                                       noticed, 4 s. mutual, 10 nodes, batch 0: apart is wrong
11    settle: the best value is not compared                                     noticed, 4 s. mutual, 10 nodes, batch 0: near is wrong
11    ranks are not copied                                                       NOT NOTICED, 27 s. seed 5: {"databases":6,"batches":302,"repair":894,
11js  a row may stand on a row of the same height                                noticed, 2 s. mutual, 6 nodes, batch 19: path is wrong
11js  new rows get the height of the round before                                noticed, 22 s. double, 60 nodes, batch 11: dist is wrong
11js  goals behind the pivot do not see removed rows                             noticed, 1 s. mutual, 10 nodes, batch 21: both is wrong
12    order: names before the number of arguments                                DOES NOT COMPILE, 32 s. round 0 on wasm: verify-ssa: $compare: 1 prob
12    order: a list is smaller than every structure                              noticed, 38 s. got    'is'(['hello world',['b',-436],['b','it\'s','é
12    sort: elements with equal keys change places                               noticed, 40 s. got    'is'(['k'(0,'y',[5]),'k'(3,'y',[1]),'k'(3,'z',[
12    sort: equal elements stay                                                  noticed, 36 s. got    'is'([['-'(0,0),'-'(0,0),'-'(0,2),'-'(2,0),'-'(
12    variables keep their marks                                                 noticed, 37 s. got    'is'([0])
12    names: a new text is in no bucket                                          noticed, 39 s. got    'is'('-'('no','no'))
12    names: a new functor is not in the chain of its name                       noticed, 34 s. got    'is'('-'('yes','no'))
12    univ: the arguments come in the other order                                noticed, 37 s. got    'is'(['f','a'(-173,_0,'é'),_1])
07    without a mistake: right, 54 s. 66 goals, 7 long runs, 5 with a collection at every call: 0 differences
07    catch: the term stays thrown                                               NOT NOTICED, 43 s. 66 goals, 7 long runs, 5 with a collection at ever
07    arithmetic: a sum that needs more than 32 bits                             NOT NOTICED, 43 s. 66 goals, 7 long runs, 5 with a collection at ever
13    without a mistake: right, 26 s. seed 5: {"databases":13,"batches":962,"compared":25974,"failed":36,"wrong":0,"modes":{"database insert":2600,"re
13    memory: a lost match: negated goals in front of the pivot are only tested before noticed, 16 s. plain, 9 nodes, batch 45: open is 3,-2, and shou
13    a lost match adds its value                                                noticed, 4 s. database, 12 nodes, batch 4: both is 6,6, and should be
13    the numbers of matches stay when a later group fails                       noticed, 3 s. database, 12 nodes, batch 40: weight is 5,2,0,-3,7,2,4,
13    after giving up, the lost matches are taken away from an empty table       noticed, 4 s. database, 12 nodes, batch 23: open is 1,-1, and should 
13    memory: a changed sum begins with 0                                        noticed, 4 s. repairs, 12 nodes, batch 2 (only new facts): all is 5, 
13    memory: a key without a match keeps its row                                noticed, 4 s. plain, 12 nodes, batch 4: weight is 6,1,3,0,1,-1,11,0,7
13    memory: a sum of 0 is no row                                               noticed, 4 s. plain, 12 nodes, batch 0 (only new facts): weight is , 
13    memory: numbers are not copied                                             noticed, 3 s. plain, 12 nodes, batch 41: weight is 5,2,0,-3,1,0,4,0,7
12    without a mistake: right, 33 s. seed 5: 7 rounds on wasm, 420 questions (compare 28, sort 28, msort 28, keysort 21, copy 21, variables 21, univ 
12    order: names before the number of arguments                                noticed, 34 s. got    'is'('>')
12    arithmetic: a sum that needs more than 32 bits                             NOT NOTICED, 33 s. seed 5: 8 rounds on wasm, 480 questions (compare 3
```
