-- 無許可譲受の枠の名称を、交付される書面の名前（猟銃用火薬類無許可譲受票）に合わせる。利用者が付けた名前は変えない
UPDATE "ammo_acquisition_permit" SET "name" = '無許可譲受票' WHERE "kind" = 'unlicensed' AND "name" = '無許可譲受';
