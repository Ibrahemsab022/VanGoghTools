/***************************************************************************************************
 * @file:           main.tsx
 * @brief:          Starts the React page inside the app's window
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     02:39 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@fontsource-variable/inter';

import { App } from './App.js';
import './app.css';


/******************* Main *******************/

const root = document.getElementById('root');

if (root !== null)
{
	createRoot(root).render(<StrictMode><App /></StrictMode>);
}
