defmodule Demo do
  def sum([], acc), do: acc
  def sum([h | t], acc) when is_integer(h), do: sum(t, acc + h)
  def sum([_ | t], acc), do: sum(t, acc)

  def keep([_ | t]) do
    pair = {:saved, t}
    cell = [:new | t]
    {pair, cell}
  end

  def keep_fixture(), do: keep([1, 2, 3])

  def same({x, x}), do: true
  def same(_), do: false
  def equal_fixture(), do: same({{nil, [1]}, {nil, [1]}})

  def classify(x) do
    result =
      case x do
        {tag, [y | _], y} when is_atom(tag) and tag === :ok -> {:hit, y}
        {tag, _, _} -> {:other, tag}
        [] -> :empty
        nil -> :none
      end

    {result, x}
  end

  def bind(x) do
    {:ok, y} = x
    y
  end

  def count(n) do
    case n do
      0 -> 0
      _ -> count(n - 1)
    end
  end

  def literals([1, 2 | t]), do: [{:λ!, true, nil} | t]
  def literals(_), do: []

  def inc(x), do: x + 1
  def inc(), do: twice(-2)
  defp twice(n), do: inc(inc(n))

  def capture([_ | tail], n) do
    f = fn
      x when is_integer(x) -> {tail, x + n}
      x -> {tail, x}
    end
    cell = [:extra | tail]
    {f.(n), f.(:other), cell}
  end

  def nested(x) do
    make = fn y -> fn z -> {x, y, z} end end
    f = make.(x + 1)
    f.(x + 2)
  end

  def apply_one(f), do: f.(1)
  def bad_arity(), do: apply_one(fn -> :ok end)

  def even(0), do: true
  def even(n), do: odd(n - 1)
  def odd(0), do: false
  def odd(n), do: even(n - 1)
  def diff(a, b), do: a - b
end
