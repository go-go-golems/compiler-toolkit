# Adapted from Elixir f1e5d770eaa6841cc9536be35794c867774d0dbc. See README.md and LICENSE.
defmodule KernelExamples do
  def id(x), do: x
  def id(x, y), do: {x, y}

  # can be reassigned
  def example0() do
    var = 1
    id(var)
    var = 2
    2 = var
    :ok
  end

  # can be reassigned inside a list
  def example1() do
    _ = [var = 1, 2, 3]
    id(var)
    _ = [var = 2, 3, 4]
    2 = var
    :ok
  end

  # can be reassigned inside a keyword list
  def example2() do
    _ = [a: var = 1, b: 2]
    id(var)
    _ = [b: var = 2, c: 3]
    2 = var
    :ok
  end

  # can be reassigned inside a call
  def example3() do
    id(var = 1)
    id(var)
    id(var = 2)
    2 = var
    :ok
  end

  # can be reassigned inside a multi-argument call
  def example4() do
    id(:arg, var = 1)
    id(:arg, var)
    id(:arg, var = 2)
    2 = var
    id(:arg, a: 1, b: var = 2)
    id(:arg, var)
    id(:arg, b: 2, c: var = 3)
    3 = var
    :ok
  end

  # arithmetic constants on match
  def example5() do
    true = (fn -1 -> true end).(-1)
    true = (fn +1 -> true end).(1)
    :ok
  end
end
