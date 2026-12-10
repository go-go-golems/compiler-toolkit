// richards: the last scheduler's counts (runRichards also checks them against the expected ones and throws)
var __last = null;
var __schedule = Scheduler.prototype.schedule;
Scheduler.prototype.schedule = function () { __last = this; return __schedule.call(this); };
function __checksum() { return __last.queueCount + ' ' + __last.holdCount; }
