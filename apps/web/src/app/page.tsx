import Link from 'next/link';
import { Apparition } from '@/components/Apparition';
import { BoutonAlerte, PastilleStock } from '@/components/BoutonAlerte';
import { BoutonInstaller } from '@/components/BoutonInstaller';
import { Diaporama } from '@/components/Diaporama';
import { MotoLivraison } from '@/components/MotoLivraison';
import { chargerCatalogue, chargerZones } from '@/lib/catalogue';
import { ENTREPRISE, lienWhatsapp } from '@/lib/entreprise';
import { fcfa } from '@/lib/format';
import { CATEGORIES } from '@/lib/types';
import styles from './vitrine.module.css';

export const dynamic = 'force-dynamic';

export default async function Vitrine() {
  const [produits, zones] = await Promise.all([chargerCatalogue(), chargerZones()]);
  const quartiers = zones.length ? zones.map((z) => z.nom).join(', ') : 'Bamako';
  const [wa1, wa2] = ENTREPRISE.whatsapp;

  return (
    <>
      <header className={styles.entete}>
        <div className={`conteneur ${styles.barre}`}>
          <strong className={styles.logo}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icones/marque.svg" alt="" width={36} height={36} className={styles.marque} />
            {ENTREPRISE.nom} <span className={styles.activite}>{ENTREPRISE.activite}</span>
          </strong>
          <nav className={styles.nav}>
            <a href="#produits">Produits</a>
            <a href="#abonnement">Abonnement</a>
            <a href="#livraison">Livraison</a>
            <a href="#contact">Contact</a>
            <Link className="bouton" href="/commander">Commander</Link>
          </nav>
        </div>
      </header>

      <main>
        <section id="livraison" className={`conteneur ${styles.livraisonMoto} ${styles.premierPlan}`}>
          <div className={styles.motoTexte}>
            <span className={styles.surTitre}>Livraison à domicile</span>
            <h2>Votre lait frais arrive en moto, jusqu&apos;à votre porte</h2>
            <p>
              Nos livreurs transportent le lait et le fenê dans une caisse isotherme fermée, pour qu&apos;ils restent frais
              du matin jusqu&apos;à chez vous.
            </p>
            {zones.length > 0 && (
              <ul className={styles.quartiers} aria-label="Quartiers livrés">
                {zones.map((z) => (
                  <li key={z.id}>{z.nom} <span>{fcfa(z.fraisFcfa)}</span></li>
                ))}
              </ul>
            )}
            <div className={styles.actions}>
              <Link className="bouton" href="/commander">Commander</Link>
              <a className="bouton vert" href={lienWhatsapp(wa1)}>WhatsApp {wa1}</a>
              <BoutonInstaller />
            </div>
          </div>
          <div className={styles.motoImage}>
            <MotoLivraison whatsapp={[wa1, wa2]} />
          </div>
        </section>

        <Diaporama whatsapp={wa1} lienWhatsapp={lienWhatsapp(wa1)} />

        <section id="produits" className="conteneur">
          <h2>Nos produits et prix</h2>
          <p className="doux">Collectés et conditionnés le jour même.</p>
          {produits.length === 0 ? (
            <p className="carte">Le catalogue est momentanément indisponible. Commandez sur WhatsApp au {wa1}.</p>
          ) : (
            <div className="grille">
              {produits.map((p) => (
                <article key={p.id} className="carte">
                  <div className={styles.pastilles}>
                    <span className="pastille">{CATEGORIES[p.categorie]}</span>
                    <PastilleStock disponible={p.disponible} />
                  </div>
                  <h3 className={styles.nomProduit}>{p.nom}</h3>
                  <p className="doux">{p.format}</p>
                  <p className={styles.prix}>{fcfa(p.prixFcfa)}</p>
                  {p.prixFcfa == null ? (
                    // Pas encore de prix : le client voit le stock et commande sur WhatsApp.
                    <a className="bouton clair" href={lienWhatsapp(wa1)}>Commander sur WhatsApp</a>
                  ) : p.disponible === 0 ? (
                    <BoutonAlerte produitId={p.id} nom={`${p.nom} ${p.format}`} />
                  ) : (
                    <Link className="bouton clair" href={`/commander?ajout=${p.id}`}>Ajouter</Link>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>

        <section className={`conteneur ${styles.bandeau}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className={styles.affiche}
            src="/images/affiche-produits-laitiers.jpg"
            alt="Nos produits laitiers frais et naturels : lait frais et fenê, sucré ou non sucré"
            width={900}
            height={966}
            loading="lazy"
          />
          <div>
            <h2>Frais et naturels</h2>
            <p>
              Notre lait vient directement de la ferme. Il est collecté le matin, conditionné le jour même et livré au
              frais. Le fenê (lait caillé) est préparé sucré ou nature, en 500 ml ou en 1 litre.
            </p>
            <Link className="bouton" href="/commander">Commander maintenant</Link>
          </div>
        </section>

        <section className="conteneur">
          <h2>Comment ça marche</h2>
          <div className="grille">
            <div className="carte"><h3>1. Commandez</h3><p>Sur le site, dans votre espace client ou par WhatsApp.</p></div>
            <div className="carte"><h3>2. Payez simplement</h3><p>Orange Money, Moov Money, Wave ou en espèces à la livraison.</p></div>
            <div className="carte"><h3>3. Recevez le matin</h3><p>Livraison au frais dans vos quartiers : {quartiers}.</p></div>
          </div>
        </section>

        <section id="abonnement" className="conteneur">
          <div className={`carte ${styles.abonnement}`}>
            <h2>Abonnez-vous : votre lait chaque jour, sans y penser</h2>
            <p>Choisissez vos produits et vos jours. Mettez en pause quand vous voyagez.</p>
            <a className="bouton" href={lienWhatsapp(wa1)}>Créer mon abonnement sur WhatsApp</a>
          </div>
        </section>

        <section id="contact" className="conteneur">
          <h2>Commandez dès maintenant</h2>
          <div className={styles.actions}>
            <a className="bouton vert" href={lienWhatsapp(wa1)}>WhatsApp {wa1}</a>
            <a className="bouton vert" href={lienWhatsapp(wa2)}>WhatsApp {wa2}</a>
          </div>
        </section>
      </main>

      <footer className={styles.pied}>
        <div className="conteneur">
          <strong>{ENTREPRISE.nom} - {ENTREPRISE.activite}</strong> · {ENTREPRISE.slogan}
          <br />
          Des produits frais, savoureux et de qualité
          <p className={styles.lienGestion}>
            <Link href="/portail">Espace grand client</Link> · <Link href="/fournisseur">Espace fournisseur</Link> · <Link href="/gestion">Espace gestion</Link>
          </p>
          <p className={styles.copyright}>Copyright © {new Date().getFullYear()} MBS&amp;MLD Consulting</p>
        </div>
      </footer>
      <Apparition />
    </>
  );
}
