-- Projects shared from the app, a group of them at a time (src/share.ts): each a page at
-- /p/<id> anybody with the link may open, the group's Enclose file to download, and what
-- the page shows of its models. What a share is made of is the account's own files
-- (`file`, src/backup.ts), kept while a share uses them ("share_file") as while a project
-- backed up does, and counted against the account's room the same way. A share taken
-- down ("takenDown") keeps its row, so that its address is not given to another, and
-- uses no files.

create table "share" ("id" text not null primary key, "userId" text not null references "user" ("id") on delete cascade, "groupId" text not null, "name" text not null, "about" text not null, "bytes" integer not null, "createdAt" integer not null, "updatedAt" integer not null, "takenDown" integer);

create unique index "share_userId_groupId_idx" on "share" ("userId", "groupId");

create table "share_file" ("shareId" text not null references "share" ("id") on delete cascade, "userId" text not null, "hash" text not null, primary key ("shareId", "hash"));

create index "share_file_userId_hash_idx" on "share_file" ("userId", "hash");

-- What people said of a share, reporting it: kept to count them by (so few go on to
-- Enclose's Slack a day), and gone with the share.

create table "share_report" ("id" text not null primary key, "shareId" text not null references "share" ("id") on delete cascade, "reason" text not null, "contact" text, "createdAt" integer not null);

create index "share_report_shareId_idx" on "share_report" ("shareId", "createdAt");
