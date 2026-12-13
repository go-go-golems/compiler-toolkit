defmodule Closures do
  def make(x), do: fn -> :ok end
  def shadow(x), do: fn x -> x end
  def captured(x), do: fn -> fn -> x end end
  def rebind(x), do: fn -> x = 1; x end
  def siblings(x), do: fn -> {x = 2, x} end
  def in_guard(x), do: fn y when x === y -> true; _ -> false end
  def invoke(f), do: f.()
  def same(f, g), do: f === g
end
