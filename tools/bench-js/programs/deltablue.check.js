// deltablue: the planner's self-checks throw through alert; the checksum is the last plan's size
var __plans = 0;
var __extract = Planner.prototype.extractPlanFromConstraints;
Planner.prototype.extractPlanFromConstraints = function (c) { var p = __extract.call(this, c); __plans += p.size(); return p; };
function __checksum() { return __plans; }
