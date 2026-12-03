-- S.C.O as an inventory unit type and sale type (matches the S.C.O purchase type)
ALTER TABLE `Inventory` MODIFY `type` ENUM('PLOT', 'SHOP', 'LAND', 'FLAT', 'PLOT_WIRE', 'SHOP_WIRE', 'SCO', 'HOUSE') NOT NULL DEFAULT 'PLOT';

ALTER TABLE `Sale` MODIFY `type` ENUM('PLOT', 'SHOP', 'LAND', 'FLAT', 'PLOT_WIRE', 'SHOP_WIRE', 'SCO', 'HOUSE') NULL;
