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

Optional body fields: `"dryRun": true` previews without saving, and `"force": true` imports a video again, replacing that recipe's text, notes and photo in Paprika, including edits. Leave the quotes off `true`, or the request is refused.

Copy the key from the Keychain yourself. Treat the scenario as holding a password: do not share or export it with the key filled in.

## What comes back

HTTP 200 for anything the app could finish, including "no recipe found". Useful fields are `status`, `recipe.name`, `recipePageUrl`, `needsReview`, `reviewTask.title` and `reviewTask.description`.

Other codes: 400 bad link or body, 401 wrong key, 404 video not available, 409 this or another video is being imported, 429 more than 100 imports today, 500 unexpected error, 502 Paprika failed, 503 not configured, 504 took too long and saved nothing.

Sending the same video again is safe. It returns `already_imported` and changes nothing, so you can run a failed one again. Make.com does not retry by itself with this setup. After a 502, wait a few minutes first. `already_imported` has no `recipe`; the name is in `paprika.name`.

## Todoist review task

Add a Todoist "Create a Task" module after the HTTP module, with a filter between them: `needsReview` equals `true`. Map the task's content to `reviewTask.title` and its description to `reviewTask.description`. This is what makes sure an estimated or missing recipe gets checked. Sending a video again creates the task again if no recipe was found, or if the recipe's notes still have a "TO CHECK" line, because this step does not look for an existing task.

## Starting point

`assets/make-blueprint.json` holds the webhook and HTTP request with placeholders. Import it into a new scenario, replace the address and key, then add the Todoist module, which needs your own connection. If you already have a scenario that catches the links, add only the HTTP and Todoist modules to it.

## Test it

1. Set `"dryRun": true` in the body and run once with a real link.
2. Check that `recipe.ingredients` looks right.
3. Remove `dryRun`, run again, and check the recipe, its photo and both labels in the Paprika app.
4. In the scenario settings, turn on the option that keeps data confidential, so the key and recipe text stay out of the run history. The blueprint leaves it off because step 2 needs to see the output.
