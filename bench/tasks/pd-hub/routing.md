# Routing evidence

The scorer follows the board's copper. If a trace reaches one terminal but leaves another disconnected, the net is open. Checks that require that connection fail. A missing model or fewer than two known terminals leaves connectivity unverified.

Pair geometry requires more than connected terminals. Each net must have tracks, and every track must connect to the terminals.

The unfinished `backplane--gpt-6.3-astra` hub lists 418 missing connections in `output/review/DRC.rpt`. The scorer checks each route independently:

- `CC5_1` reaches J6, but `CC5_2` is open between J6.B5 and U16.4.
- An open on `VBUS5` fails both the switched path and its 5 A screen.
- All five data links have open pairs and fail the geometry check.
- Both crystal nets, `/XI` and `/XO`, are routed.
