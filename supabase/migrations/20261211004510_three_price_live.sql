-- Approved first live slice: three Precio rounds. Preserve tested catalog and rules.
insert into private.manifests (manifest_id, rules_version, definition)
select 'tres-precios-v1', rules_version,
  definition || jsonb_build_object(
    'manifest_id', 'tres-precios-v1',
    'rounds', jsonb_build_array(definition->'rounds'->0, definition->'rounds'->1, definition->'rounds'->5))
from private.manifests where manifest_id = 'seis-rondas-v1';

-- Existing runs retain their frozen manifest; this selects the next lobby's rules.
update private.rooms set manifest_id = 'tres-precios-v1'
where id = '00000000-0000-4000-8000-000000000001';
