USE hyperdeliv;

INSERT IGNORE INTO platform_settings (setting_key, setting_value) VALUES
  ('service_food_enabled', 'true'),
  ('service_print_enabled', 'true'),
  ('service_courier_enabled', 'true'),
  ('base_delivery_fee', '20'),
  ('service_fee', '10'),
  ('courier_small_fee', '35'),
  ('courier_medium_fee', '65'),
  ('courier_large_fee', '110'),
  ('delivery_radius_km', '8'),
  ('operational_hours', '07:00 - 23:00'),
  ('announcement_banner', 'Fast local delivery for home-cooked food, parcels, and printouts.');
