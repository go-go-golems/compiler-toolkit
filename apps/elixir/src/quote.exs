# Parse only. No evaluation, macro expansion or loading of the module being parsed.
Code.require_file("json.exs", __DIR__)

defmodule QuoteSource do
  def parse(source, file) do
    # Tag literal pairs, lists and scalars to keep their source positions.
    ast =
      Code.string_to_quoted!(source,
        file: file,
        columns: true,
        literal_encoder: fn value, m -> {:ok, {0, m, value}} end
      )

    case ast do
      {:defmodule, _, [{:__aliases__, _, names}, [{{0, _, :do}, body}]]} ->
        %{file: file, name: Enum.join(names, "."), clauses: Enum.map(forms(body), &definition/1)}

      other ->
        unsupported(other)
    end
  end

  defp loc(m), do: "#{m[:line]}:#{m[:column]}"
  defp forms({:__block__, _, xs}), do: xs
  defp forms(x), do: [x]
  defp body(x), do: Enum.map(forms(x), &expr/1)
  defp guarded({:when, _, [head, guard]}), do: {head, %{guard: expr(guard)}}
  defp guarded(head), do: {head, %{}}

  defp definition({visibility, m, [head, [{{0, _, :do}, rhs}]]})
       when visibility in [:def, :defp] do
    {{name, _, args}, guard} = guarded(head)

    Map.merge(guard, %{
      name: name,
      visibility: visibility,
      at: loc(m),
      patterns: Enum.map(args || [], &expr/1),
      body: body(rhs)
    })
  end

  defp definition(x), do: unsupported(x)

  defp clause({:->, m, [heads, rhs]}) do
    {patterns, guard} =
      case heads do
        [{:when, _, xs}] ->
          {patterns, [condition]} = Enum.split(xs, -1)
          {patterns, %{guard: expr(condition)}}
        _ -> {heads, %{}}
      end
    Map.merge(guard, %{at: loc(m), patterns: Enum.map(patterns, &expr/1), body: body(rhs)})
  end

  defp clause(x), do: unsupported(x)

  defp expr({0, m, n}) when is_integer(n),
    do: %{at: loc(m), kind: :integer, digits: Integer.to_string(n)}

  defp expr({:+, m, [{0, _, n}]}) when is_integer(n), do: expr({0, m, n})
  defp expr({:-, m, [{0, _, n}]}) when is_integer(n), do: expr({0, m, -n})
  defp expr({0, m, a}) when is_atom(a), do: %{at: loc(m), kind: :atom, name: a}
  defp expr({0, m, {a, b}}), do: expr({:{}, m, [a, b]})
  defp expr({:{}, m, xs}), do: %{at: loc(m), kind: :tuple, items: Enum.map(xs, &expr/1)}
  # Keyword pairs carry metadata on the atom, including in calls without brackets.
  defp expr({{0, m, a} = key, value}) when is_atom(a), do: expr({:{}, m, [key, value]})
  defp expr([{{0, m, a}, _} | _] = xs) when is_atom(a), do: cons(m, xs)
  defp expr({0, m, xs}) when is_list(xs), do: cons(m, xs)
  defp expr({0, m, value}), do: raise("#{loc(m)} unsupported literal #{inspect(value)}")

  defp expr({:fn, m, clauses}),
    do: %{at: loc(m), kind: :fn, clauses: Enum.map(clauses, &clause/1)}

  defp expr({{:., _, [callee]}, m, args}),
    do: %{at: loc(m), kind: :apply, callee: expr(callee), args: Enum.map(args, &expr/1)}

  defp expr({:case, m, [value, [{{0, _, :do}, clauses}]]}) do
    %{at: loc(m), kind: :case, value: expr(value), clauses: Enum.map(clauses, &clause/1)}
  end

  defp expr({name, m, nil}) when is_atom(name), do: %{at: loc(m), kind: :var, name: name}

  defp expr({name, m, args}) when is_atom(name) and is_list(args) do
    if name in [:%, :%{}, :<<>>, :__aliases__] or
         match?([{{0, _, :do}, _} | _], List.last(args)),
       do: unsupported({name, m, args})

    %{at: loc(m), kind: :call, name: name, args: Enum.map(args, &expr/1)}
  end

  defp expr(x), do: unsupported(x)

  defp cons(m, []), do: %{at: loc(m), kind: :empty}
  defp cons(_, [{:|, m, [h, t]}]), do: %{at: loc(m), kind: :cons, head: expr(h), tail: expr(t)}
  defp cons(m, [h | t]), do: %{at: loc(m), kind: :cons, head: expr(h), tail: cons(m, t)}

  defp unsupported({name, m, _}), do: raise("#{loc(m)} unsupported #{inspect(name)}")
  defp unsupported(x), do: raise("unsupported #{inspect(x)}")
end

[file] = System.argv()

try do
  IO.read(:stdio, :eof) |> QuoteSource.parse(file) |> Transport.json() |> IO.puts()
rescue
  e ->
    IO.puts(:stderr, "#{file}:#{Exception.message(e)}")
    System.halt(1)
end
