# Close when done

Each transfer identity in AutoExit is modelled by one row. A complete poll arms it on observed activity and drops it on removal. A restored finished row cannot arm itself. EngineHost skips incomplete polls and resets the policy when disabled or restarted. Blocked represents any other unfinished row, stream, processing job or pending delivery. Early.cfg demonstrates shutting down during unrelated work.
