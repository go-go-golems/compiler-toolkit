SELECT tool_call_id AS id, tool_name AS tool, timestamp AS at, duration_ms AS ms,
       emitting_turn_index AS turn, success, file_path AS path, command,
       json_extract(arguments_json, '$.run_in_background') AS background,
       substr(result, -4000) AS tail
FROM tool_calls
WHERE tool_name IN ('Bash', 'Write', 'Edit', 'MultiEdit')
ORDER BY timestamp, tool_call_id
