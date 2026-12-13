import { account } from "./account.js"
import { settle } from "./batch.js"
const post = account(10)
export const accepted = settle(post, [-6, -5, 4, -7])
