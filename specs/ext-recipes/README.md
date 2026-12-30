# Ext result layouts

An Ext search uses three class names from the currently applied source list. A rejected update must leave the layout alone. Restarting Maglev must select the same layout again.

Run `node scripts/check-models.js specs/ext-recipes` and `node scripts/test-list-recipes.js`.

## States

```mermaid
stateDiagram-v2
  [*] --> BuiltIn
  BuiltIn --> Updated: new signed file with a valid recipe saved
  Updated --> Updated: newer signed file with a valid recipe saved
  Updated --> BuiltIn: newer signed file with no usable recipe saved
  Updated --> Updated: restart or rejected update
  BuiltIn --> BuiltIn: restart or rejected update
```

## Rules

| Rule | In plain words |
|---|---|
| `TypeOK` | Every layout is a complete recipe or the built-in default. |
| `OnlyCommitted` | The parser uses the layout belonging to the most recent signed file successfully saved at a higher serial. |

## Designs tried

| Design | Result |
|---|---|
| `ExtRecipe.cfg` | The parser reads the applied file. All seven states pass. |
| `Early.cfg` | Reading an incoming recipe before the list check commits it breaks `OnlyCommitted` in one step. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `Receive` | `utils/lists/check.ts` checks the signature and serial, `utils/lists/schema.ts` filters the recipe and `utils/lists/index.ts` applies the saved result to `utils/lists/store.ts`. |
| `Restart` | `startListUpdates` in `utils/lists/index.ts` loads the saved file. The parser in `utils/search/providers/ext.ts` reads `extRecipe()` from `utils/search/extRecipe.ts`. |

## What the model leaves out

Two serials cover newer, same and older deliveries. Recipes A and B stand for distinct valid names. The executable test checks the actual field limits, signed file handling and saved HTML. The model treats a failed signature, invalid file or unavailable network as an update that cannot commit.
