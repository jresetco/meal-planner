# Make.com setup

Make.com cannot run a Claude skill, so it calls the same app endpoint the skill uses. Nothing here has been run inside Make.com yet: check each step against the screen, since Make.com renames things.

## The request

| Setting | Value |
|---|---|
| Module | HTTP, "Make a request" |
| URL | `https://YOUR-APP-ADDRESS/api/import/youtube` |
| Method | POST |
| Header | `x-import-key`: the value of `IMPORT_API_KEY` |
| Header | `Content-Type`: `application/json` |
| Body type | Raw, JSON |
| Body | `{"url": "{{the YouTube link from your trigger}}"}` |
| Parse response | Yes |
| Timeout | 300 seconds. The default of 40 is too short when AI watches the video |

The `url` value can be the bare link or text that contains one, such as a Todoist task title, as long as the text has no double quotes, backslashes, tabs or line breaks. If it might, build the body with Make's "Create JSON" module.

Optional body fields: `"dryRun": true` previews without saving, and `"force": true` rebuilds a recipe that was imported before and overwrites edits made in Paprika.

Copy the key from the Keychain yourself. Treat the scenario as holding a password: do not share or export it with the key filled in.

## What comes back

HTTP 200 for anything the app could finish, including "no recipe found". Useful fields are `status`, `recipe.name`, `recipePageUrl`, `needsReview`, `reviewTask.title` and `reviewTask.description`.

Other codes: 400 bad link, 401 wrong key, 404 video not available, 502 Paprika failed, 503 not configured.

Sending the same video again is safe. It returns `already_imported` and changes nothing, so Make.com can retry a failed run.

## Todoist review task

Add a Todoist "Create a Task" module after the HTTP module, with a filter between them: `needsReview` equals `true`. Map the task's content to `reviewTask.title` and its description to `reviewTask.description`. This is what makes sure an estimated or missing recipe gets checked. Sending the same recipe-less video twice creates the task twice, because this step does not look for an existing one.

## Starting point

`assets/make-blueprint.json` holds the webhook and HTTP request with placeholders. Import it into a new scenario, replace the address and key, then add the Todoist module, which needs your own connection. If you already have a scenario that catches the links, add only the HTTP and Todoist modules to it.

## Test it

1. Set `"dryRun": true` in the body and run once with a real link.
2. Check that `recipe.ingredients` looks right.
3. Remove `dryRun`, run again, and check the recipe in Paprika.
4. In the scenario settings, turn on the option that keeps data confidential, so the key and recipe text stay out of the run history. The blueprint leaves it off because step 2 needs to see the output.
