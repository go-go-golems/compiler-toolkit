# OTP 26 has no :json. Only the transport's maps, arrays, names and strings.
defmodule Transport do
  def json(map) when is_map(map) do
    "{" <> Enum.map_join(map, ",", fn {k, v} -> json(k) <> ":" <> json(v) end) <> "}"
  end

  def json(xs) when is_list(xs), do: "[" <> Enum.map_join(xs, ",", &json/1) <> "]"
  def json(atom) when is_atom(atom), do: json(Atom.to_string(atom))

  def json(text) when is_binary(text) do
    escaped =
      for <<c::utf8 <- text>>, into: "" do
        case c do
          ?" -> "\\\""
          ?\\ -> "\\\\"
          n when n < 32 -> "\\u" <> String.pad_leading(Integer.to_string(n, 16), 4, "0")
          n -> <<n::utf8>>
        end
      end

    "\"" <> escaped <> "\""
  end
end
