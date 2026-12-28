# Backup download target integrity

Export keeps a portable download target byte for byte. If it detects private URL components or lacks proof that the engine kept the whole page link, it exports only an omission count for that row. Restore rejects unsafe links from older archives and includes those rows in the failure count. This covers direct files and video page targets.

The unsafe configurations rewrite a target on export, assume an unproved page is intact, rewrite a legacy target on import, or lose the count of omitted rows.
