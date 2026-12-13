defmodule Siblings do
  def siblings(x) do
    u = {x = 2, x}
    v = [x = 3, x]
    w = pair(x = 4, x)
    {u, v, w, x}
  end

  defp pair(a, b), do: {a, b}
end
