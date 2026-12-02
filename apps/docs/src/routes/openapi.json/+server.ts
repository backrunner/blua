import contract from '../../../../api-worker/openapi/openapi.json';

export const prerender = true;
export const GET = () => Response.json(contract);
