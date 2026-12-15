-- Existing forms remain no-contact. No reply information enters brief values or receipts.
ALTER TABLE guestbook_enquiry_scopes ADD COLUMN form_version INTEGER NOT NULL DEFAULT 1 CHECK(form_version IN (1,2));
ALTER TABLE guestbook_enquiries ADD COLUMN reply_json TEXT CHECK(reply_json IS NULL OR json_valid(reply_json));

-- A rejected brief must never regain a contact address when reviewed again.
CREATE TRIGGER guestbook_erase_reply AFTER UPDATE OF status,values_json ON guestbook_enquiries
WHEN NEW.reply_json IS NOT NULL AND (NEW.values_json IS NULL OR NEW.status IN ('expired','deleted','rejected'))
BEGIN
  UPDATE guestbook_enquiries SET reply_json=NULL WHERE id=NEW.id;
END;

-- Switching back to an earlier configuration must not revive old consent.
CREATE TRIGGER guestbook_close_previous_reply_form AFTER UPDATE OF active_revision ON guestbook_resources
WHEN NEW.active_revision IS NOT OLD.active_revision
BEGIN
  UPDATE guestbook_enquiry_scopes SET enabled=0,revision=revision+1,updated_at=CURRENT_TIMESTAMP
  WHERE resource_id=NEW.id AND kind='standalone' AND form_version=2 AND enabled=1
    AND configuration_revision IS NOT NEW.active_revision;
END;
