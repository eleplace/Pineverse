import { useEffect, useState } from "react";
import { useTheme } from "../context/ThemeContext";
import {
  Search,
  RefreshCw,
  Mail,
  Phone,
} from "lucide-react";

export default function AppEnquiries() {
  const { colors } = useTheme();

  const [enquiries, setEnquiries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");


  const fetchEnquiries = async () => {
    try {

      setLoading(true);

      const response = await fetch(
        "https://pineapplebyele.com/pineverse-api/get_app_enquiries.php"
      );

      const result = await response.json();

      console.log(result);

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Failed to fetch enquiries"
        );
      }

      setEnquiries(result.data || []);

    } catch (err) {

      setError(err.message);

    } finally {

      setLoading(false);

    }
  };


  useEffect(() => {
    fetchEnquiries();
  }, []);



  const filteredData = enquiries.filter((item) =>
    item.fullname
      ?.toLowerCase()
      .includes(search.toLowerCase())
  );



  if (loading) {
    return (
      <div
        className="p-6"
        style={{
          color: colors.textMuted,
        }}
      >
        Loading enquiries...
      </div>
    );
  }



  if (error) {
    return (
      <div
        className="p-6"
        style={{
          color: "#ff6b6b",
        }}
      >
        {error}
      </div>
    );
  }



  return (
    <div className="p-6">


      {/* Header */}
      <div className="flex justify-between items-center mb-6">


        <div>

          <div
            className="flex items-center gap-2 text-xs font-bold tracking-widest uppercase"
            style={{
              color: colors.accentPrimary,
            }}
          >
            <span>〽</span>
            BUSINESS OVERVIEW
          </div>


          <h1
            className="text-3xl font-bold mt-2"
            style={{
              color: colors.textPrimary,
            }}
          >
            App Enquiries
          </h1>


          <p
            className="mt-1"
            style={{
              color: colors.textMuted,
            }}
          >
            Manage customer enquiries from mobile app
          </p>


        </div>



        <button
          onClick={fetchEnquiries}
          className="flex items-center gap-2 px-5 py-3 rounded-xl"
          style={{
            background: colors.accentNavActive,
            color: colors.textPrimary,
            border: `1px solid ${colors.borderSubtle}`,
          }}
        >

          <RefreshCw size={16}/>

          Refresh

        </button>


      </div>





      {/* Search */}
      <div
        className="flex items-center gap-3 px-4 py-3 rounded-xl mb-5"
        style={{
          background: colors.sidebarBg,
          border:`1px solid ${colors.borderSubtle}`,
        }}
      >

        <Search
          size={18}
          color={colors.textMuted}
        />

        <input
          placeholder="Search enquiries..."
          value={search}
          onChange={(e)=>setSearch(e.target.value)}
          className="bg-transparent outline-none w-full"
          style={{
            color:colors.textPrimary,
          }}
        />

      </div>





      {/* Table Card */}

      <div
        className="rounded-2xl overflow-hidden"
        style={{
          background: colors.sidebarBg,
          border:`1px solid ${colors.borderSubtle}`,
        }}
      >


        <table className="w-full">


          <thead>

            <tr
              style={{
                background: colors.accentNavActive,
                color: colors.textPrimary,
              }}
            >

              <th className="px-5 py-4 text-left text-xs">
                ID
              </th>

              <th className="px-5 py-4 text-left text-xs">
                CUSTOMER
              </th>

              <th className="px-5 py-4 text-left text-xs">
                CONTACT
              </th>

              <th className="px-5 py-4 text-left text-xs">
                CATEGORY
              </th>

              <th className="px-5 py-4 text-left text-xs">
                CITY
              </th>

              <th className="px-5 py-4 text-left text-xs">
                STATUS
              </th>

            </tr>

          </thead>




          <tbody>


          {
            filteredData.length > 0 ?

            filteredData.map((item)=>(

              <tr
                key={item.id}
                className="border-t"
                style={{
                  borderColor:colors.borderSubtle,
                }}
              >


                <td
                  className="px-5 py-4 text-sm"
                  style={{
                    color:colors.textMuted
                  }}
                >
                  #{item.id}
                </td>



                <td className="px-5 py-4">

                  <p
                    className="font-semibold"
                    style={{
                      color:colors.textPrimary
                    }}
                  >
                    {item.fullname}
                  </p>

                  <p
                    className="text-xs"
                    style={{
                      color:colors.textMuted
                    }}
                  >
                    {item.email}
                  </p>

                </td>




                <td className="px-5 py-4">

                  <div
                    className="flex items-center gap-2 text-sm"
                    style={{
                      color:colors.textMuted
                    }}
                  >

                    <Phone size={14}/>

                    {item.phone_number}

                  </div>

                </td>




                <td
                  className="px-5 py-4 text-sm"
                  style={{
                    color:colors.textMuted
                  }}
                >
                  {item.query_category_name || "-"}
                </td>




                <td
                  className="px-5 py-4 text-sm"
                  style={{
                    color:colors.textMuted
                  }}
                >
                  {item.city_name || "-"}
                </td>




                <td className="px-5 py-4">

                  <span
                    className="px-3 py-1 rounded-full text-xs font-semibold"
                    style={{
                      background:colors.accentBadgeBg,
                      color:colors.accentPrimary,
                    }}
                  >
                    {item.status}
                  </span>


                </td>



              </tr>

            ))

            :

            <tr>

              <td
                colSpan="6"
                className="text-center py-8"
                style={{
                  color:colors.textMuted
                }}
              >
                No enquiries found
              </td>

            </tr>

          }


          </tbody>


        </table>


      </div>


    </div>
  );
}