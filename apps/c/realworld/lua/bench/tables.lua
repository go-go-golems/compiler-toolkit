-- tables.lua — tables, sorting and the garbage collector: N pseudo-random integers (a fixed LCG) sorted, a hash table
-- of their decimal strings, and lookups. Prints checksums for N = arg[1] or 200000.
local N = tonumber(arg and arg[1]) or 200000
local x = 12345
local function rnd() x = (x * 1103515245 + 12345) % 2147483648; return x end
local a = {}
for i = 1, N do a[i] = rnd() % 1000000 end
table.sort(a)
local sum = 0
for i = 1, N, 97 do sum = sum + a[i] end
local h = {}
for i = 1, N do h[tostring(a[i])] = i end
local found = 0
for i = 1, N do if h[tostring(i * 5)] then found = found + 1 end end
local keys = 0
for _ in pairs(h) do keys = keys + 1 end
print(string.format("tables(%d): first %d last %d sampled-sum %d keys %d found %d", N, a[1], a[N], sum, keys, found))
