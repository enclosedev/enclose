import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import App from "./App.tsx"
import { Porting } from "@/components/porting"
import { ThemeProvider } from "@/components/theme-provider.tsx"
import { connect } from "@/lib/store"
import { useThemes } from "@/lib/themes"

const root = createRoot(document.getElementById("root")!)

if (window.cad) {
  void useThemes.getState().load()
  // (bringing the projects into packages as the app opens, it says so and nothing else:
  // the window is loaded afresh once that is done)
  void window.cad.porting.state().then((porting) => {
    if (!porting) connect()
    root.render(
      <StrictMode>
        <ThemeProvider defaultTheme="dark">
          {porting ? <Porting porting={porting} /> : <App />}
        </ThemeProvider>
      </StrictMode>
    )
  })
} else {
  root.render(
    <p className="p-6 text-sm text-muted-foreground">
      This is the window of the Enclose desktop app. Start it with{" "}
      <code>npm run dev</code>.
    </p>
  )
}
