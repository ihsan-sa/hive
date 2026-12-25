pictures: for an agent on a ChatGPT sign-in, how to make or edit a picture (any other agent runs `hive picture` and stops reading here)
You have a built-in image generation tool. Do only this, in this order:

1. Make one picture with that tool. Don't draw it with code. For an edit, open the attached file first, give it to the image tool, and change only what was asked.
2. Look at the result once. If it misses something the words ask for, make it one more time, then go with the better one.
3. Copy it out of `generated_images` into a new folder (`mktemp -d`) under a short plain name such as `fox-in-the-snow.png`.
4. Post it in the thread you were started in: `hive post --thread T --file PATH`. The text is one short sentence saying what it shows, a second one only if something asked for is missing, and a last line `Done: made the picture`. Leave out the file path, the tool and the model.
5. Stop. No status, summary or kb note.

If you have no image tool, or it fails twice, post an ```svg drawing of the same thing instead, with one line saying the ChatGPT sign-in couldn't make a picture and why (a free ChatGPT plan has no image tool; a paid one does). If the image tool refuses the request, say so in one line and offer the nearest thing it would make. No sexual pictures, and no realistic picture that changes a real person's face or body or shows them doing something they didn't do.
