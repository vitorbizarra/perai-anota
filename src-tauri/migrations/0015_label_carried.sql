-- Labels created only because a page moved in from another workspace. They
-- are deleted when no page carries them any more, so moving a page back
-- leaves nothing behind. Labels the user created or edited keep 0.
ALTER TABLE labels ADD COLUMN carried INTEGER NOT NULL DEFAULT 0;

-- Development builds of 0.3.0 left such labels behind without the flag:
-- drop the ones no page carries. Released databases have no labels yet.
DELETE FROM labels WHERE id NOT IN (SELECT label_id FROM page_labels);
