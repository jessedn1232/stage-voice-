import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Shell } from "./components/Shell";
import { HostStudio } from "./pages/HostStudio";
import { InterpretPage } from "./pages/Interpret";
import { Landing } from "./pages/Landing";
import { ListenPage } from "./pages/Listen";
import { ZoomGuide } from "./pages/ZoomGuide";

export function App() {
  return (
    <BrowserRouter>
      <Shell>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/host" element={<HostStudio />} />
          <Route path="/host/:code" element={<HostStudio />} />
          <Route path="/listen" element={<ListenPage />} />
          <Route path="/listen/:code/:lang" element={<ListenPage />} />
          <Route path="/listen/:code" element={<ListenPage />} />
          <Route path="/interpret" element={<InterpretPage />} />
          <Route path="/zoom" element={<ZoomGuide />} />
        </Routes>
      </Shell>
    </BrowserRouter>
  );
}
