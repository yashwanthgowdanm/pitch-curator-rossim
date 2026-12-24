# Publish the simulator on GitHub Pages

There is nothing to build. The page is plain files.

1. On GitHub, create a new **public** repository, for example `pitch-curator`.
2. Unzip the project. On the repository page choose **Add file > Upload files** and drag in everything **inside** the `pitch-curator` folder. `index.html` must sit at the top level.
3. Commit.
4. Open **Settings > Pages**. Under **Build and deployment** choose **Deploy from a branch**, then branch `main` and folder `/ (root)`. Save.
5. After a minute or two the simulator is at `https://YOUR-NAME.github.io/pitch-curator/`.

Or with git:

```
cd pitch-curator
git init -b main
git add .
git commit -m "Pitch Curator simulator, ROS 2 code and firmware"
git remote add origin https://github.com/YOUR-NAME/pitch-curator.git
git push -u origin main
```

Folders that start with a dot, such as `.github`, are hidden on a Mac and may be missed when you drag. The simulator works without them. You only lose the automatic tests.

To try it on your own computer, open `index.html`. If the film does not play that way, run `python3 -m http.server` in the folder and open `http://localhost:8000`.
