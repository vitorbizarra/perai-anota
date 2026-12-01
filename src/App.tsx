import { t } from "./i18n";
import "./App.css";

function App() {
  return (
    <main className="welcome">
      <h1>{t("appName")}</h1>
      <p>{t("welcomeTagline")}</p>
    </main>
  );
}

export default App;
