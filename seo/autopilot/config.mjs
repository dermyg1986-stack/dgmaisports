// Autopilot settings. Edit, then redeploy the Netlify project.
export default {
  "target": "drillpitch.com",
  "siteUrl": "https://www.drillpitch.com",
  "country": "GB",
  "competitors": [],
  "seedKeywords": [
    "football drills",
    "football training session plan",
    "u10 football drills",
    "u12 football session plan",
    "rondo drills",
    "pressing drills football",
    "football warm up drills",
    "grassroots football coaching"
  ],
  "limits": {
    "maxAhrefsUnitsPerRun": 15000,
    "refdomainsPerCompetitor": 200,
    "keywordIdeasPerRun": 300,
    "pitchesPerRun": 15,
    "briefsPerRun": 3
  },
  "linkGap": {
    "minCompetitorsLinking": 2,
    "minDR": 10
  },
  "winnableKeyword": {
    "maxDifficulty": 25,
    "minVolume": 50,
    "weakestTop10DRMax": 30
  },
  "claudeModel": "claude-opus-5-5"
};
