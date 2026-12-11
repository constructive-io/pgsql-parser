SELECT * FROM t1 JOIN t2 USING (id) AS "Using ""Alias";
SELECT * FROM (t1 JOIN t2 ON t1.id = t2.id) AS "Join Alias";
SELECT * FROM json_to_record('{}') AS "Range ""Alias" (id int);

CREATE TYPE my_type ("Input" = textin, "Output" = textout);
CREATE TYPE my_range AS RANGE ("Subtype" = int4);
ALTER TYPE my_type SET ("Receive" = textrecv);

CREATE AGGREGATE my_aggregate(ORDER BY "My Schema"."Input Type") (sfunc = aggregate_step, stype = int4);
