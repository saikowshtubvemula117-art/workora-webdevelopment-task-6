# Folio

A four-page portfolio site with one shared header and footer, three projects with small, quick screenshots, its own title and description on every page, and a 404 page.

**Built for:** Workora Web Development, Task 6 (Multi-Page Portfolio Website)

**See it live:** https://saikowshtubvemula117-art.github.io/folio/

![Folio in a browser](screenshot.png)

## What it does

- Home, Projects, About and Contact pages, with one header and footer shared by all of them
- The current page marked in the navigation, for the eye and for screen readers (aria-current)
- Three projects, each with a screenshot, a short write-up and links to the live site and the code
- Its own title and description on every page, for search results and browser tabs
- Screenshots resized and saved as WebP, four to six times smaller, with width, height and lazy loading
- A 404 page that helps a lost visitor back to the home page

## Running it locally

You need Node.js 20 or newer for the small web server and the checks. There is nothing to install with npm.

1. In this folder, run `node serve.mjs`.
2. Open http://localhost:8080 in your browser.
3. Run the checks: `node check.mjs`.
4. Open http://localhost:8080/no-such-page: you should see your 404 page.

## How I checked it

- `node check.mjs` runs the checks that came with the task.
- By hand: WRITE WHAT YOU TESTED (404 PAGE, KEYBOARD, PHONE WIDTH).
- Lighthouse (mobile) scores: WRITE PERFORMANCE, ACCESSIBILITY, BEST PRACTICES, SEO.

## What this project taught me

WRITE TWO OR THREE SENTENCES IN YOUR OWN WORDS: WHAT WAS NEW, WHAT WAS HARD, WHAT YOU WOULD DO NEXT.
