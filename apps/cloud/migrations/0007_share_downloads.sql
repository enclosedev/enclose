-- When a share's Enclose file was downloaded (src/share.ts, /p/<id>/download): by the
-- app, adding it from the page's Add to Enclose, or by a browser, where the app is not
-- there. Only when: not by whom, nor from where. Kept to count them by, for Enclose's
-- own admin page. A share stopped, or its account deleted, leaves its downloads tied to
-- nothing ("shareId" null): times alone, still counted in the totals.

create table "share_download" ("shareId" text references "share" ("id") on delete set null, "at" integer not null);

create index "share_download_shareId_idx" on "share_download" ("shareId", "at");

create index "share_download_at_idx" on "share_download" ("at");
