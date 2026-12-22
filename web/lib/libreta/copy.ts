import { currentEdition } from '../edition-routes.ts';

export const LIBRETA_TITLE = 'Libreta';
export const LIBRETA_DESCRIPTION =
  currentEdition() === 'web'
    ? 'El plan de tu equipo: jugadas, lineups, roles, llamadas y callouts. Se guarda en vuestro espacio y se puede exportar como fichero.'
    : 'El plan de tu equipo: jugadas, lineups, roles, llamadas y callouts. Se guarda en este PC y se comparte como fichero.';
