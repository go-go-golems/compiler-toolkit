defmodule Allocation do
  def walk(0, acc), do: acc
  def walk(n, acc) do
    {x, y} = {n, acc}
    [z | _] = [x]
    step = fn value -> value + z end
    walk(n - 1, step.(y))
  end

  def churn(0, last), do: last
  def churn(n, _), do: churn(n - 1, [n])

  def retain(0, xs), do: xs
  def retain(n, xs), do: retain(n - 1, [n | xs])

  def guarded(x) do
    {_, y} = {x + 1, :ok}
    y
  end

  def first_error(x), do: {guarded(x), missing(x)}
  defp missing(:ok), do: :ok

  def escape(f), do: f.(f)
  def wrong(), do: (fn x -> x end).()
end
