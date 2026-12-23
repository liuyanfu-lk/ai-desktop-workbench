import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App,{Evidence} from './App'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {window.pane?<Evidence/>:<App />}
  </StrictMode>,
)
