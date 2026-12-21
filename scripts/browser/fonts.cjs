// The test viewport uses Meridian's default system font. Avoid downloading
// the three optional Settings fonts when building this temporary app.
module.exports = {
  "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&display=swap":
    "@font-face {font-family: 'IBM Plex Sans'; src: local('Arial');}",
  "https://fonts.googleapis.com/css2?family=Inter:wght@100..900&display=swap":
    "@font-face {font-family: 'Inter'; src: local('Arial');}",
  "https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700&display=swap":
    "@font-face {font-family: 'Roboto'; src: local('Arial');}",
};
