// Legacy prototype endpoint retired; current clients use authenticated /api/v04-music.
export default function(req,res){res.setHeader('Cache-Control','no-store');return res.status(410).json({error:'Cette API a été remplacée par la version actuelle d’Artisong.'});}
