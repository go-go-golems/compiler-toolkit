-- strings.lua — the string library: formatting, concatenation through table.concat, patterns (gsub, gmatch, find)
-- and a hash of the result. Prints checksums for N = arg[1] or 100000.
local N = tonumber(arg and arg[1]) or 100000
local parts = {}
for i = 1, N do parts[i] = string.format("%d:%x:%s;", i, i * 7, ("ab"):rep(i % 5)) end
local s = table.concat(parts)
local t, n = s:gsub("(%d+):(%x+)", "%2=%1")
local words = 0
for w in t:gmatch("[%a]+") do words = words + #w end
local h = 0
for i = 1, #t, 13 do h = (h * 31 + t:byte(i)) % 4294967296 end
local pos, count = 1, 0
while true do
  local i = t:find("ab;", pos, true)
  if not i then break end
  count = count + 1; pos = i + 3
end
print(string.format("strings(%d): length %d subs %d letters %d hash %d found %d", N, #t, n, words, h, count))
