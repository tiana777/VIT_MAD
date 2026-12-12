"""Seed vendors (expediteurs) from a tab-separated list."""

import csv
import io
import logging

from backend.app.infrastructure.database.connection import SessionLocal
from backend.app.infrastructure.persistence.models import VendorORM

logger = logging.getLogger(__name__)

# Tab-separated data: name\tphone\taddress (one vendor per line, quotes allowed for multiline)
VENDORS_DATA = r"""Maestro MDG\t325074467\tFaravohitra akaiky EKAR
GOLDENRAMA\t349056592\tTSARALALANA
Niaina Tascha\t347493868\tambohimangakely ikianja
Truc Mada All\t343971236\tSabotsy Namehana ( ateriny au bureau)
Manuella Rab\t345475327\tAnkadifotsy eo @ Popety
SA Acessoires\t\tCITIC behoririka
Mialy Landry\t349302800\tAnkadifotsy
Ando lalaina\t345961095\tAmbondrona antaninandro
JEJO BOUTIQUE\t343120271\tAmbondrona en face FJKM
Jenn Jma\t343809691\tBehoririka
Jany Rasamoely\t342520692\tAndravoahangy
Aicha Tania\t346265165\tAnkadindramamy na Ankatso
Carène Miangola\t340627608\tAmbondrona
Faby Fabīola\t"Rasalama de\nmidina 40m otran'ny hoe ho any besarety dia misy oe laptop city dia rehefa eo miantso"\t381097557/ 0347680091
Saÿa Rah/shopping by SA\t381894447\lateriny au bureau
mme veromanitra\t341276732\titaosy cité
amyna elysa\t343224276\lateriny au bureau
mme gaelle\t385153731	
Miray Andriambelo\t348246949\tAndravoahangy Ambony Ampitany MDG Manjantiana
"Mme Tiavina 
Stéphanie Tiavina Tsimanantsahala"\t345664722\tsoavina gendarme
fara nomena\t343244895	
meva women\t038 45 936 17	
Aura Madagascar\t326548978\tandrefan'ambohjanahary
Liantsoa Iharifitia\t327958276	
Christiana Fenosoa\t034 74 794 84\tmandrimena andoharanofotsy
Sarah Rak (Mvola:Mitia)\t327015535\tAndravoahangy ambony
Mika Andriamiadana\t341191701\lateriny au bureau
Globe\tpage fb (Trh Commercial)\tglobe Behoririka
mme Maholy (whatsapp)\t343961717\lateriny au bureau
zokin'i madama\t"0349486020/037 31 805 19"\tsoavimbahoaka
O divers Madagascar\t\teretin au bureau
Manyola Yve\t325422748\tambolokandrina
Annah andria\tWhatsapp (0383624156)\teretin au bureau
Mme Hajasoa\t325969389\tanterinandro jovena
\t330425139\t
mr feno\t346977709	
Gildas batomanantsoa\t347216801\tmamory ivato
RMR shania\t323162654\tmahazoarivo
Ravaka ravelomananan\t349454107\tambatoroka ambany
DREAM SHOP\t343066993	
Mr Henriot\t341991637\lateriny au bureau
VICTORIA\t345831688	
NIAINA NATACHA\t388547696\tanosibe eo am akoho
MAMI SOA\t330278769\tankatso ei am 119
SEI AI\t034 36 466 77\tambatolampy antehiroka arret bus 114
MME ANNAH\t346692958	
MR TOVO (fille ou garcon)\t348475300	
MME MIANGALY\t345080892	
MR JONATHAN\t347863261	
MME CHRISTINE\t=+261 38 93 948 00/0388287690\tTSIMBAZAZA BNI
O'DIVERS\t344184104	
SI SHOES\t34 80 107 78	
MME AINA\t343570260\tANKADIFOTSY
mi ra shop\t349298770\ateria am bureau
MME DINA SOA\t345548887	
Andry MC Animateur Chanteur\t384689540\tAnkazomanga Banque Smmec
VOAHARY RANAIVOSON\t381843239\tILAFY
nounoucha\t344083742	
ady gasy\t385707975	
RIK IRIAH\t330425139	
cynthia/top vente/1001 article\t348457214	
mme maelle\t340616616\tanosizato
Ando lalaina\t034 59 610 95	
ny felana\t344141449	
mme faniry\t347912656\twhatsapp
MME DINA\t345548887	
MR TIAVINA\t381654492	
MR LANDRY\t349302800\tANKADIFOTSY/WHATSAPP
KOLOINA/JEJO BOUTIQUE AMBONDRONA\t386098023	
harilanto\t388322359	
MR mandresy/speedy shop\t340017884	
mr mamihasina\t340978070	
mme lala/mihaja soamananjara\t344055783	
mme marinah/glamour\t0329490348/0346996926	
tohy cedric/shopeverse\t345567641	
lalaina hlt\t034 27 280 90\tampanotokana
tinasoa mode\t345048981	
mme cynthia\t389748465	
mr olivier\t0349036883/0341590845\tandranomena arret bus 154
mme kiady\t346989205	
Cindy Axelle\t034 73 165 32\tN'essentielle - Immeuble Colis express Ambohibao près station total ato amin'ny 1er étage
Tiricia Sing\t034.12.529.57\tankadindratombo
mme Ialy\t0334114264/0329588377	
ONY /Petites pépites\t"0348290403/038 81 984 15 "\t
Be coquette\t340769827	
Annah safidisoa/andel,mg\t340869897	
aliah hari's\t388167849	
meilin raza\t342686322	
Véro Yasumi Inuzuka\t034 08 951 67	
mme hanitriniaina\t340374302	
IALY RABELISA\t334114264	
VALERIE\t345980263\tANALAMAHITSY
hanitriniala\t389105999	
farah ran\t387511175	
mme sandra\t342188951	
mme karen\t0383570268/0337537552	
BOUTIQUE WANNA\t034 76 122 33/038 06 336 17	
Mr loic\t0338741483/+261 33 02 178 72\tantsirabe
SAL'OHY\t344548839	
MAMITIANA RAN\t341894218"""
