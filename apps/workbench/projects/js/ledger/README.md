# A modular ledger

The first debit leaves four. The next would overdraw the account, so it fails without changing the balance. The credit and last debit both succeed. The entry exports the count of accepted transactions.

**Expected result**  `{"accepted":3}`

## Follow account.js:account

Open the three files in order from main.js to account.js to batch.js. In the IR picker find post and its captured balance. Follow the rejected path in CFG, then look at settle to find the caller that counts true results. Modules use Bytecode and Ign.

## Try an edit

Reverse the order of the middle two entries. The accepted count can hide a different final balance. Return the accepted flag for one extra transaction of minus two and compare.
