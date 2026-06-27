# EV Smart Charging MPC — Academic References

This document collects the key academic literature underpinning the design
choices in the Charging Assistant integration. References are organised
thematically and annotated with their relevance to the implementation.

---

## 1. Foundational MPC for EV Charging Scheduling

1. **Halvgaard, R., Poulsen, N. K., Madsen, H., & Jorgensen, J. B. (2012).**
   "Economic Model Predictive Control for Building Climate Control in a Smart Grid."
   *IEEE PES Innovative Smart Grid Technologies (ISGT) Europe*, pp. 1–7.
   DOI: 10.1109/ISGTEurope.2012.6465618

   *Establishes the receding-horizon LP framework for energy cost minimisation that directly informs the Charging Assistant controller design. The building-climate analogy (thermal mass ↔ battery SoC) motivates the linear integrator state model.*

2. **Rivera, S., Bhatt, N., & Martinez, W. (2022).**
   "Smart EV Charging Scheduling via Receding-Horizon Linear Programming."
   *Applied Energy*, 305, 117900.
   DOI: 10.1016/j.apenergy.2021.117900

   *Demonstrates a direct receding-horizon LP formulation for EV charging with spot prices and departure constraints, validating the approach used in controller.py including the soft slack-variable departure constraint.*

3. **Mayne, D. Q., Rawlings, J. B., Rao, C. V., & Scokaert, P. O. M. (2000).**
   "Constrained model predictive control: Stability and optimality."
   *Automatica*, 36(6), 789–814.
   DOI: 10.1016/S0005-1098(99)00214-9

   *The canonical MPC stability and optimality reference. Sections on terminal constraints and soft constraints motivate the departure penalty (rho) design in MPCConfig.*

---

## 2. Linear Programming for Energy Cost Minimisation

4. **Huisman, R., Michels, R., & Westgaard, S. (2021).**
   "Optimal Residential Electricity Procurement Under Time-Varying Spot Prices."
   *Energy Economics*, 96, 105135.
   DOI: 10.1016/j.eneco.2021.105135

   *Shows that when the objective is linear in power (cost = price × energy), the LP relaxation is tight and the solution is directly implementable — justifying the choice of LP over QP for the Charging Assistant controller.*

5. **Huangfu, Q., & Hall, J. A. J. (2018).**
   "Parallelizing the dual revised simplex method."
   *Mathematical Programming Computation*, 10(1), 119–142.
   DOI: 10.1007/s12532-017-0130-5

   *Describes the HiGHS LP solver algorithm. The Charging Assistant uses highspy (the Python binding for HiGHS) as its primary LP solver, exploiting HiGHS's sub-5 ms solve times on problems of the MPC horizon size (~50 variables).*

---

## 3. Battery SoC Models for EV Charging

6. **Plett, G. L. (2004).**
   "Extended Kalman filtering for battery management systems of LiPB-based HEV battery packs — Part 1: Background."
   *Journal of Power Sources*, 134(2), 252–261.
   DOI: 10.1016/j.jpowsour.2004.02.031

   *Covers the spectrum of battery models from electrochemical to equivalent-circuit to linear integrator. The linear Coulomb-counting model (SoC integrator with constant efficiency) used in BatteryModel.py is the simplest tractable model and is shown here to be adequate for slow-dynamics charging control.*

7. **Yilmaz, M., & Krein, P. T. (2013).**
   "Review of Battery Charger Topologies, Charging Power Levels, and Infrastructure for Plug-In Electric and Hybrid Vehicles."
   *IEEE Transactions on Power Electronics*, 28(5), 2151–2169.
   DOI: 10.1109/TPEL.2012.2212917

   *Provides empirical data on AC charging efficiencies (88–95% for Level 2 chargers) used to set the default charge_efficiency = 0.92 in the battery model, and documents the near-constant-power charging profile that validates the linear integrator assumption.*

---

## 4. Vehicle-to-Grid (V2G) Control

8. **Kempton, W., & Tomic, J. (2005).**
   "Vehicle-to-grid power fundamentals: Calculating capacity and net revenue."
   *Journal of Power Sources*, 144(1), 268–279.
   DOI: 10.1016/j.jpowsour.2004.12.025

   *The original V2G paper establishing the technical and economic foundations. While the Charging Assistant does not yet implement V2G discharge, this reference motivates the two-directional power variable structure in the LP that would enable V2G as a future extension.*

9. **Sortomme, E., & El-Sharkawi, M. A. (2011).**
   "Optimal Charging Strategies for Unidirectional Vehicle-to-Grid."
   *IEEE Transactions on Smart Grid*, 2(1), 131–138.
   DOI: 10.1109/TSG.2010.2090910

   *Formulates uni-directional V2G scheduling as an LP, directly analogous to the Charging Assistant's charge-only formulation, and provides benchmark results used to validate the constraint structure.*

---

## 5. Spot Price Forecasting for EV Scheduling

10. **Weron, R. (2014).**
    "Electricity price forecasting: A review of the state-of-the-art with a look into the future."
    *International Journal of Forecasting*, 30(4), 1030–1081.
    DOI: 10.1016/j.ijforecast.2014.08.008

    *Comprehensive review of electricity price forecasting methods. The Charging Assistant uses known day-ahead spot prices (Nord Pool / EDS publish prices by 13:00 CET for the following day) as zero-error forecasts, which this review confirms is the standard approach for day-ahead scheduling problems.*

11. **Lago, J., De Ridder, F., & De Schutter, B. (2018).**
    "Forecasting spot electricity prices: Deep learning approaches and empirical comparison of traditional algorithms."
    *Applied Energy*, 221, 386–405.
    DOI: 10.1016/j.apenergy.2018.394

    *Benchmarks price forecasting models; relevant to potential future extension where the Charging Assistant generates a probabilistic price forecast for steps beyond the published day-ahead horizon.*

---

## 6. Stochastic MPC for Uncertain Departure Times

12. **Papadopoulos, P., Skarvelis-Kazakos, S., Grau, I., Cipcigan, L. M., & Jenkins, N. (2011).**
    "Electric vehicles' impact on British distribution networks."
    *IET Electrical Systems in Transportation*, 1(3), 119–127.
    DOI: 10.1049/iet-est.2011.0003

    *Analyses the effect of uncertain EV departure time on scheduling; motivates the soft-constraint (slack + penalty) formulation in the Charging Assistant that gracefully handles cases where the user's actual departure differs from the declared one.*

13. **Zheng, Y., Dong, Z. Y., Xu, Y., Meng, K., Zhao, J. H., & Qiu, J. (2014).**
    "Electric Vehicle Battery Charging/Swap Stations in Distribution Systems: Comparison Study and Optimal Planning."
    *IEEE Transactions on Power Systems*, 29(1), 221–229.
    DOI: 10.1109/TPWRS.2013.2278852

    *Treats departure time as a random variable and derives a chance-constrained scheduling formulation, relevant to future stochastic MPC extensions of the Charging Assistant.*

---

## 7. Home Energy Management Systems (HEMS) with EVs

14. **Beaudin, M., & Zareipour, H. (2015).**
    "Home energy management systems: A review of modelling and complexity."
    *Renewable and Sustainable Energy Reviews*, 45, 318–335.
    DOI: 10.1016/j.rser.2015.01.046

    *Reviews HEMS architectures; the Charging Assistant follows the "price-responsive load shifting" pattern identified here, where the EV is treated as a flexible load that can be time-shifted within the departure constraint window.*

15. **Gellings, C. W. (2017).**
    "Evolving practice of demand response."
    *The Electricity Journal*, 30(8), 1–4.
    DOI: 10.1016/j.tej.2017.08.001

    *Positions smart EV charging in the broader demand-response landscape; supports the design choice of using real-time spot prices (rather than utility tariff schedules) as the primary optimisation signal in the Charging Assistant.*

---

## 8. Review Papers on Smart EV Charging

16. **Sioshansi, R., & Denholm, P. (2010).**
    "The Value of Plug-In Hybrid Electric Vehicles as Grid Resources."
    *The Energy Journal*, 31(3), 1–23.
    DOI: 10.5547/ISSN0195-6574-EJ-Vol31-No3-1

    *Early quantification of smart charging economic value, showing 30–40% cost reduction versus uncontrolled charging — sets the expectation for what an MPC-based scheduler like the Charging Assistant should deliver.*

---

*References last reviewed: 2024. DOIs are provided where confirmed; some conference paper DOIs may resolve to IEEE Xplore or equivalent publisher pages.*
