// Comptes de test par rôle, créés dans la base de test par frontend/cypress/scripts/preparer_comptes_test.py.
// Les mots de passe viennent des variables CYPRESS_PWD_* générées par le lanceur de tests.
const API_URL: string = Cypress.env("API_URL") || "http://127.0.0.1:8000/api/v1";

const COMPTES: Record<string, { username: string; variable: string }> = {
  SUPER_ADMIN: { username: "cypress-admin", variable: "PWD_SUPER_ADMIN" },
  SUPERVISEUR: { username: "cypress-superviseur", variable: "PWD_SUPERVISEUR" },
  RECEPTIONNISTE: { username: "cypress-reception", variable: "PWD_RECEPTIONNISTE" },
};

// Jetons réels obtenus par /auth/login avant chaque test (un par rôle).
const jetons: Record<string, string> = {};

beforeEach(() => {
  Object.entries(COMPTES).forEach(([role, compte]) => {
    const motDePasse: string = Cypress.env(compte.variable);
    if (!motDePasse) {
      throw new Error(`CYPRESS_${compte.variable} absent : lancez la suite via le lanceur de tests.`);
    }
    cy.request({
      method: "POST",
      url: `${API_URL}/auth/login`,
      body: { username: compte.username, password: motDePasse },
    }).then((res) => {
      jetons[role] = res.body.access_token;
    });
  });
});

// Le jeton envoyé au backend correspond au rôle choisi par le test (tms_user_role).
// Ainsi l'en-tête et /auth/me restent cohérents avec le profil simulé.
function injecterJeton(win: Window): void {
  const role = win.localStorage.getItem("tms_user_role") || "SUPER_ADMIN";
  const jeton = jetons[role] || jetons["SUPER_ADMIN"];
  if (jeton) {
    win.localStorage.setItem("tms_token", jeton);
  }
}

Cypress.Commands.overwrite("visit", (originalFn: any, url: any, options: any) => {
  const opts: any = { ...(options || {}) };
  const onBeforeLoadTest = opts.onBeforeLoad;
  opts.onBeforeLoad = (win: Window) => {
    if (onBeforeLoadTest) {
      onBeforeLoadTest(win);
    }
    injecterJeton(win);
  };
  return originalFn(url, opts);
});

Cypress.on("window:before:load", (win) => {
  if (!win.localStorage.getItem("tms_user_role")) {
    win.localStorage.setItem("tms_user_role", "SUPER_ADMIN");
  }
  if (!win.localStorage.getItem("tms_username")) {
    win.localStorage.setItem("tms_username", "cypress-test");
  }
  if (!win.localStorage.getItem("tms_user_nom")) {
    win.localStorage.setItem("tms_user_nom", "Utilisateur Cypress");
  }
});
