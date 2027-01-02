-- A ninth official map, for Auckland north of Long Bay. Name, description and bounds are the same
-- as in src/data/maps.ts.

insert into app.maps (slug, name, description, south, west, north, east, scale_m)
select m.slug, m.name, m.description, m.south, m.west, m.north, m.east,
       app.haversine_m(m.south, m.west, m.north, m.east)
from (values
  ('north', 'Hibiscus Coast and North',
   'North of Long Bay: Orewa, Silverdale and the Whangaparāoa Peninsula, and inland through Dairy Flat and Wainui to Kaukapakapa.',
   -36.68, 174.45, -36.55, 174.86)
) as m (slug, name, description, south, west, north, east)
on conflict (slug) do nothing;

-- Put the locations already checked on it, by the rule of app.admin_save_checked: every one inside
-- the bounds, verified or not, as only verified ones are counted and dealt. Places that players
-- added to community maps never go on an official map.
insert into app.map_locations (map_id, location_id)
select m.id, l.id
from app.locations l
join app.maps m on m.slug = 'north'
  and l.lat between m.south and m.north and l.lng between m.west and m.east
where l.source = 'pool'
on conflict do nothing;

select app.refresh_map_counts();
