# Read pinned source as syntax. Never execute the upstream module.
defmodule Extract do
  @rev "f1e5d770eaa6841cc9536be35794c867774d0dbc"
  def cases(file, blob) do
    root = "https://raw.githubusercontent.com/elixir-lang/elixir/#{@rev}/lib/elixir/test/elixir/"
    {text, 0} = System.cmd("curl", ["-fsSL", root <> file])
    obj = "blob #{byte_size(text)}" <> <<0>> <> text
    ^blob = Base.encode16(:crypto.hash(:sha, obj), case: :lower)
    Code.string_to_quoted!(text)
  end

  def extract do
    kernel = cases("kernel_test.exs", "72d04a403ee565cb302cbc22479d0b6fa916930e")
    fun = cases("kernel/fn_test.exs", "b1f8f4b4267a09728047aad5ba56ef5a85aa6e5d")
    {_, [tests]} = Macro.prewalk(kernel, [], fn
      {:describe, _, ["=/2", [do: {:__block__, _, forms}]]} = n, acc -> {n, [forms | acc]}
      n, acc -> {n, acc}
    end)
    {_, [arithmetic]} = Macro.prewalk(fun, [], fn
      {:test, _, ["arithmetic constants on match", _]} = n, acc -> {n, [n | acc]}
      n, acc -> {n, acc}
    end)
    # The remaining test exercises ++ in patterns and charlist sigils.
    [_, _, _, _, _, {:test, _, ["++/2 works in matches", _]}] = tests
    IO.puts("# Adapted from Elixir #{@rev}. See README.md and LICENSE.")
    IO.puts("defmodule KernelExamples do\n  def id(x), do: x\n  def id(x, y), do: {x, y}")
    for {{:test, _, [name, [do: body]]}, index} <- Enum.with_index(Enum.take(tests, 5) ++ [arithmetic]) do
      # Literal matches check every assertion independently, even when a test has several.
      result = Macro.prewalk(body, fn
        {:assert, _, [{:==, _, [x, n]}]} when is_integer(n) -> {:=, [], [n, x]}
        {:assert, _, [x]} -> {:=, [], [true, x]}
        x -> x
      end)
      IO.puts("\n  # #{name}\n  def example#{index}() do")
      for line <- String.split(Macro.to_string(result), "\n"), do: IO.puts("    " <> line)
      IO.puts("    :ok\n  end")
    end
    IO.puts("end")
  end
end

Extract.extract()
