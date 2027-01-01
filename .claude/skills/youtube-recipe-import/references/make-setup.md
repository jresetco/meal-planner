# Make.com setup

Make.com cannot run a Claude skill, so it calls the same app endpoint the skill uses. Make only passes a link on. The app does the import and the Todoist work, which keeps the number of Make credits low.

## From Todoist (the normal way)

Add one route to the scenario that already watches Todoist, for tasks with the `recipe` label whose content or description contains `youtu`. James's scenario only routes Inbox tasks without a due date, so other tasks are not imported. The route needs one HTTP step, and can have a Google Sheets step after it to log the link.

| Setting | Value |
|---|---|
| Module | HTTP (version 4), "Make a request" |
| Authentication type | API key, in the header, parameter name `x-import-key`, allowed origin `https://YOUR-APP-ADDRESS` |
| URL | `https://YOUR-APP-ADDRESS/api/import/youtube` |
| Method | POST |
| Body content type | application/json, as a JSON string |
| Body content | `{"todoistTaskId": "{{id of the Todoist task}}"}` |
| Allow redirects | No |
| Error handler | Skip |

The Skip handler matters: Make switches off a scenario that starts instantly after its first unhandled error, and that would stop every other route too.

If other routes in the same router would also match the link, exclude `youtu` from them. A router runs every route whose filter passes.

The app answers 202 at once and then, for each task:

1. reads the link from the task's content or description, and checks the `recipe` label;
2. imports the recipe, and tries once more after 3 minutes if an AI step failed;
3. creates a "Check recipe" task in the meal-planner project when something needs checking;
4. completes the original task, only once the recipe is confirmed in Paprika. Otherwise the task stays open with a comment that says why.

The server needs `TODOIST_API_TOKEN`. Tasks wait in memory, one at a time. If the app restarts, or is down when Make calls, the task stays open in Todoist without a comment. Run the skill on it, or add the task again. A task with more than one video, or with a playlist, channel or clip link, is not imported and gets a comment.

Credits: 1 for the trigger, 1 for the HTTP step, and 1 for the log row if you add it. A "Check recipe" task costs 1 more, because the trigger sees that new task too. Filters, routers and the Skip handler are free.

## From anything else

Send `{"url": "a YouTube link"}` instead. The answer comes when the import is done, so set the timeout to 300 seconds. Text around the link is fine if it has no double quotes, backslashes, tabs or line breaks.

- `"dryRun": true` previews without saving.
- `"force": true` imports a video again, replacing that recipe's text, notes and photo in Paprika, including edits. Leave the quotes off `true`, or the request is refused.
- Useful fields in the answer: `status`, `recipe.name`, `recipePageUrl`, `needsReview`, `reviewTask.title` and `reviewTask.description`. With this form the app does not touch Todoist.
- Sending the same video again is safe. It returns `already_imported` and changes nothing.

`assets/make-blueprint.json` is a starter scenario for this form, with a webhook and placeholders. It uses Make's older HTTP module and has not been tried in Make.

## Error codes

400 bad link or body, 401 wrong key, 404 video not available, 409 this or another video is being imported, 429 too many imports today or waiting, 500 unexpected error, 502 Paprika failed, 503 not configured, 504 took too long and saved nothing. After a 502, wait a few minutes before trying again.

## The key

Copy it from the Keychain yourself and save it in Make as a connection, so it stays out of the scenario and its exports.
