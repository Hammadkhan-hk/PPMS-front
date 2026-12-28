-- HOBC as a third kind of fuel, next to petrol and diesel.
alter table public.products drop constraint products_fuel_type_check;
alter table public.products add constraint products_fuel_type_check check (fuel_type in ('petrol', 'diesel', 'hobc'));

-- private.save_product() and public.workspace() stay as they were, apart from the words replaced here.
-- When either is next written out in full, keep these changes.
do $$
declare
  body text; shown constant text := '(case p.fuel_type when ''hobc'' then ''HOBC'' else initcap(p.fuel_type) end)';
  kinds constant text := '(''Petrol'', ''Diesel'', ''Lubricant'')';
begin
  body := pg_get_functiondef('private.save_product(jsonb, private.context)'::regprocedure);
  if (length(body) - length(replace(body, kinds, ''))) / length(kinds) <> 1 then raise exception 'save_product is not as expected'; end if;
  execute replace(body, kinds, '(''Petrol'', ''Diesel'', ''HOBC'', ''Lubricant'')');

  body := pg_get_functiondef('public.workspace(uuid)'::regprocedure);
  if (length(body) - length(replace(body, 'initcap(p.fuel_type)', ''))) / length('initcap(p.fuel_type)') <> 2 then raise exception 'workspace is not as expected'; end if;
  execute replace(body, 'initcap(p.fuel_type)', shown);
end $$;
