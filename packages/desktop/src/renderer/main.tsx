/***************************************************************************************************
 * @file:           main.tsx
 * @brief:          Starts the React page inside the app's window
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     04:28 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App.js';
import './app.css';


/******************* Main *******************/

const root = document.getElementById('root');

if (root !== null)
{
	createRoot(root).render(<StrictMode><App /></StrictMode>);
}
