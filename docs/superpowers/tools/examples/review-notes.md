Named checks:
- No function returns the answer position before the round is answered (round shape has only pano_id).
- Ownership is checked on every game function; other players get unknown_game, not a different error that leaks existence.
- Row locking makes double submit record one result.
- Late rule is exactly deadline + 2 s by server time; the client cannot supply times, scores or positions of answers.
- Stale locations are excluded from every draw; map counts refresh.
- XP and badges awarded once, atomically with the final guess.
- Behaviour matches src/api/localApi.ts where the plan is silent.
