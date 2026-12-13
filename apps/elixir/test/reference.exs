# The only execution of Elixir source here is this checked-in, trusted module.
Code.require_file("../src/json.exs", __DIR__)
Code.require_file("../examples/demo.ex", __DIR__)

defmodule ExReference do
  def data(x) when is_integer(x), do: [:integer, Integer.to_string(x)]
  def data(x) when is_atom(x), do: [:atom, Atom.to_string(x)]
  def data(x) when is_tuple(x), do: [:tuple, Enum.map(Tuple.to_list(x), &data/1)]
  def data(x) when is_list(x), do: [:list, Enum.map(x, &data/1)]

  def sample({name, args}) do
    input = %{name: name, args: Enum.map(args, &data/1)}

    try do
      Map.put(input, :value, data(apply(Demo, name, args)))
    rescue
      e -> Map.put(input, :error, inspect(e.__struct__))
    end
  end
end

samples = [
  sum: [[], 0],
  sum: [[2, :skip, 5], 0],
  sum: [[-1, false, 3], 9_007_199_254_740_993],
  sum: [:oops, 0],
  keep_fixture: [],
  same: [{[], nil}],
  equal_fixture: [],
  classify: [{:ok, [1, 2], 1}],
  classify: [{:bad, [1], 1}],
  classify: [{:ok, [1], 2}],
  classify: [{2, [3], 3}],
  classify: [[]],
  classify: [nil],
  classify: [false],
  bind: [{:ok, {}}],
  bind: [{:bad, 0}],
  # Beyond even a minimal recursive Node frame on the gate's 4000 KiB stack.
  count: [50000],
  literals: [[1, 2, false]],
  literals: [[1]],
  inc: [],
  inc: [:oops],
  capture: [[1, 2, 3], 7],
  nested: [4],
  bad_arity: [],
  apply_one: [:not_a_function],
  even: [10],
  odd: [10],
  inc: [536_870_911],
  inc: [-536_870_913],
  diff: [0, 13_842_930_184_928_349_272_194_438_001_238],
  diff: [-536_870_912, 1],
  diff: [-1, -536_870_913],
  diff: [13_842_930_184_928_349_272_194_438_001_238, 13_842_930_184_928_349_272_194_438_001_237]
]

IO.puts(
  Transport.json(%{
    elixir: System.version(),
    otp: System.otp_release(),
    samples: Enum.map(samples, &ExReference.sample/1)
  })
)
