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
end
